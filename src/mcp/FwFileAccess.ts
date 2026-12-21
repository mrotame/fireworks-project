import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { decodeFwFile, encodeFwFile, FwFileError } from '../show/FwFormat';
import { ShowProject } from '../show/ShowTypes';
import { McpDomainError } from './McpError';

export interface SaveFwResult {
  filePath: string;
  bytesWritten: number;
}

export interface ReadFwResult {
  filePath: string;
  project: ShowProject;
  bytesRead: number;
}

/**
 * Validates and resolves a .fw file path strictly.
 * Any directory on disk is permitted, but the path MUST be explicitly provided
 * and MUST end with `.fw` (case-insensitive).
 */
export function validateFwFilePath(rawPath: string): string {
  if (typeof rawPath !== 'string' || rawPath.trim().length === 0) {
    throw new McpDomainError(
      'MISSING_FILE_PATH',
      'O caminho de destino do arquivo .fw é obrigatório.',
      'Pergunte ao usuário em qual pasta e com qual nome (.fw) salvar ou abrir o arquivo.'
    );
  }

  const trimmed = rawPath.trim();
  if (trimmed.includes('\0')) {
    throw new McpDomainError(
      'INVALID_EXTENSION',
      'Caminho de arquivo inválido.',
      'Informe um caminho válido terminando com a extensão .fw.'
    );
  }

  const resolved = path.resolve(trimmed);
  if (path.extname(resolved).toLowerCase() !== '.fw') {
    throw new McpDomainError(
      'INVALID_EXTENSION',
      `Acesso negado: o PyroLab MCP só permite ler e gravar arquivos com extensão ".fw" (recebido: "${path.basename(resolved)}").`,
      'Informe um caminho de arquivo terminando com ".fw", por exemplo "/caminho/meu-show.fw".'
    );
  }

  return resolved;
}

export async function readFwFileFromDisk(rawPath: string): Promise<ReadFwResult> {
  const filePath = validateFwFilePath(rawPath);

  let stat: Awaited<ReturnType<typeof fs.stat>>;
  try {
    stat = await fs.stat(filePath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    if (code === 'ENOENT') {
      throw new McpDomainError(
        'FILE_NOT_FOUND',
        `Arquivo .fw não encontrado em "${filePath}".`,
        'Verifique o caminho informado ou peça ao usuário o caminho exato do arquivo .fw.'
      );
    }
    throw new McpDomainError(
      'READ_FAILED',
      `Não foi possível acessar o arquivo "${filePath}": ${(err as Error).message}`,
      'Verifique as permissões de leitura e se o caminho não é um link simbólico quebrado.'
    );
  }

  if (stat.isDirectory()) {
    throw new McpDomainError(
      'PATH_IS_DIRECTORY',
      `O caminho informado "${filePath}" é uma pasta, não um arquivo .fw.`,
      'Informe o caminho completo incluindo o nome do arquivo terminando em .fw.'
    );
  }

  let fileBuf: Buffer;
  try {
    fileBuf = await fs.readFile(filePath);
  } catch (err) {
    throw new McpDomainError(
      'READ_FAILED',
      `Falha ao ler o arquivo "${filePath}": ${(err as Error).message}`
    );
  }

  const arrayBuffer = new ArrayBuffer(fileBuf.byteLength);
  new Uint8Array(arrayBuffer).set(fileBuf);

  try {
    const project = decodeFwFile(arrayBuffer);
    return {
      filePath,
      project,
      bytesRead: fileBuf.byteLength,
    };
  } catch (err) {
    if (err instanceof FwFileError) {
      throw new McpDomainError(
        'INVALID_FW_FILE',
        err.message,
        'Verifique se o arquivo é um show .fw válido gerado pelo PyroLab e não está truncado ou corrompido.',
        { fwErrorCode: err.code }
      );
    }
    throw err;
  }
}

export async function saveFwFileToDisk(
  project: ShowProject,
  rawPath: string,
  overwrite = false
): Promise<SaveFwResult> {
  const filePath = validateFwFilePath(rawPath);
  const parentDir = path.dirname(filePath);

  // Check if target already exists
  let existingStat: Awaited<ReturnType<typeof fs.lstat>> | null = null;
  try {
    existingStat = await fs.lstat(filePath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    if (code !== 'ENOENT') {
      throw new McpDomainError(
        'WRITE_FAILED',
        `Não foi possível verificar o destino "${filePath}": ${(err as Error).message}`
      );
    }
  }

  if (existingStat) {
    if (existingStat.isDirectory()) {
      throw new McpDomainError(
        'PATH_IS_DIRECTORY',
        `O caminho "${filePath}" já existe e é uma pasta.`,
        'Escolha um caminho de arquivo válido terminando em .fw.'
      );
    }
    if (!overwrite) {
      throw new McpDomainError(
        'FILE_ALREADY_EXISTS',
        `O arquivo "${filePath}" já existe e não foi sobrescrito por segurança.`,
        'Peça confirmação explícita ao usuário para sobrescrever (e passe overwrite: true) ou escolha outro nome .fw.'
      );
    }
  }

  // Verify parent directory exists and is a directory
  try {
    const parentStat = await fs.stat(parentDir);
    if (!parentStat.isDirectory()) {
      throw new McpDomainError(
        'WRITE_FAILED',
        `O diretório pai "${parentDir}" não é uma pasta válida.`,
        'Informe um caminho dentro de uma pasta existente.'
      );
    }
  } catch (err) {
    if (err instanceof McpDomainError) throw err;
    throw new McpDomainError(
      'WRITE_FAILED',
      `A pasta de destino "${parentDir}" não existe ou não está acessível.`,
      'Peça ao usuário um caminho em uma pasta existente.'
    );
  }

  let encoded: ArrayBuffer;
  try {
    encoded = encodeFwFile(project);
  } catch (err) {
    if (err instanceof FwFileError) {
      throw new McpDomainError('INVALID_FW_FILE', err.message, undefined, {
        fwErrorCode: err.code,
      });
    }
    throw err;
  }

  const bytes = Buffer.from(encoded);
  const tempPath = path.join(
    parentDir,
    `.${path.basename(filePath)}.${randomBytes(6).toString('hex')}.tmp`
  );

  try {
    await fs.writeFile(tempPath, bytes, { flag: 'wx' });
    try {
      await fs.rename(tempPath, filePath);
    } catch (renameErr) {
      const code = (renameErr as NodeJS.ErrnoException | undefined)?.code;
      if (code === 'EXDEV' || code === 'EPERM' || code === 'EEXIST') {
        await fs.copyFile(tempPath, filePath);
        await fs.unlink(tempPath).catch(() => {});
      } else {
        throw renameErr;
      }
    }
  } catch (err) {
    await fs.unlink(tempPath).catch(() => {});
    if (err instanceof McpDomainError) throw err;
    throw new McpDomainError(
      'WRITE_FAILED',
      `Falha ao gravar o arquivo "${filePath}": ${(err as Error).message}`,
      'Verifique as permissões de escrita na pasta de destino.'
    );
  }

  return {
    filePath,
    bytesWritten: bytes.byteLength,
  };
}
