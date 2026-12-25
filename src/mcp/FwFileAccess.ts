import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { decodeFwFileWithBlobs, encodeFwFile, FwFileError } from '../show/FwFormat';
import { ShowProject } from '../show/ShowTypes';
import { McpDomainError } from './McpError';

export interface SaveFwResult {
  filePath: string;
  bytesWritten: number;
}

export interface ReadFwResult {
  filePath: string;
  project: ShowProject;
  /** Audio blob bytes decoded from the file (empty for light `.fw` shows). */
  audioBlobs: Map<string, Uint8Array>;
  bytesRead: number;
}

export interface SaveFwOptions {
  /** FR-014: allows overwriting an existing `.fw` WITH embedded audio in light format. */
  confirmAudioDiscard?: boolean;
  /** FR-016: allows saving a `.fwc` whose stash has items without bytes (pending). */
  allowIncompleteAudio?: boolean;
}

function isFwcPath(resolvedPath: string): boolean {
  return path.extname(resolvedPath).toLowerCase() === '.fwc';
}

/**
 * Validates and resolves a .fw/.fwc file path strictly.
 * Any directory on disk is permitted, but the path MUST be explicitly provided
 * and MUST end with `.fw` or `.fwc` (case-insensitive).
 */
export function validateFwFilePath(rawPath: string): string {
  if (typeof rawPath !== 'string' || rawPath.trim().length === 0) {
    throw new McpDomainError(
      'MISSING_FILE_PATH',
      'O caminho de destino do arquivo (.fw ou .fwc) é obrigatório.',
      'Pergunte ao usuário em qual pasta e com qual nome (.fw ou .fwc) salvar ou abrir o arquivo.'
    );
  }

  const trimmed = rawPath.trim();
  if (trimmed.includes('\0')) {
    throw new McpDomainError(
      'INVALID_EXTENSION',
      'Caminho de arquivo inválido.',
      'Informe um caminho válido terminando com a extensão .fw ou .fwc.'
    );
  }

  const resolved = path.resolve(trimmed);
  const extension = path.extname(resolved).toLowerCase();
  if (extension !== '.fw' && extension !== '.fwc') {
    throw new McpDomainError(
      'INVALID_EXTENSION',
      `Acesso negado: o PyroLab MCP só permite ler e gravar arquivos com extensão ".fw" ou ".fwc" (recebido: "${path.basename(resolved)}").`,
      'Informe um caminho de arquivo terminando com ".fw" ou ".fwc", por exemplo "/caminho/meu-show.fwc".'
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
        `Arquivo .fw/.fwc não encontrado em "${filePath}".`,
        'Verifique o caminho informado ou peça ao usuário o caminho exato do arquivo (.fw ou .fwc).'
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
      `O caminho informado "${filePath}" é uma pasta, não um arquivo .fw/.fwc.`,
      'Informe o caminho completo incluindo o nome do arquivo terminando em .fw ou .fwc.'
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
    const decoded = decodeFwFileWithBlobs(arrayBuffer);
    return {
      filePath,
      project: decoded.project,
      audioBlobs: decoded.audioBlobs,
      bytesRead: fileBuf.byteLength,
    };
  } catch (err) {
    if (err instanceof FwFileError) {
      throw new McpDomainError(
        'INVALID_FW_FILE',
        err.message,
        'Verifique se o arquivo é um show .fw/.fwc válido gerado pelo PyroLab e não está truncado ou corrompido.',
        { fwErrorCode: err.code }
      );
    }
    throw err;
  }
}

export async function saveFwFileToDisk(
  project: ShowProject,
  rawPath: string,
  overwrite = false,
  audioBlobs?: ReadonlyMap<string, Uint8Array>,
  options?: SaveFwOptions
): Promise<SaveFwResult> {
  const filePath = validateFwFilePath(rawPath);
  const parentDir = path.dirname(filePath);
  const targetIsFwc = isFwcPath(filePath);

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

  const existingIsFile = existingStat !== null && !existingStat.isDirectory();

  if (existingStat) {
    if (existingStat.isDirectory()) {
      throw new McpDomainError(
        'PATH_IS_DIRECTORY',
        `O caminho "${filePath}" já existe e é uma pasta.`,
        'Escolha um caminho de arquivo válido terminando em .fw ou .fwc.'
      );
    }
    if (!overwrite) {
      throw new McpDomainError(
        'FILE_ALREADY_EXISTS',
        `O arquivo "${filePath}" já existe e não foi sobrescrito por segurança.`,
        'Peça confirmação explícita ao usuário para sobrescrever (e passe overwrite: true) ou escolha outro nome .fw/.fwc.'
      );
    }
  }

  // FR-014 (no MCP): overwriting an EXISTING `.fw` that contains embedded audio
  // would silently drop the music — refuse unless explicitly confirmed.
  if (existingIsFile && !targetIsFwc && !options?.confirmAudioDiscard) {
    let existingHasEmbeddedAudio = false;
    try {
      const existingBuf = await fs.readFile(filePath);
      const existingBuffer = new ArrayBuffer(existingBuf.byteLength);
      new Uint8Array(existingBuffer).set(existingBuf);
      const decodedExisting = decodeFwFileWithBlobs(existingBuffer);
      existingHasEmbeddedAudio = (decodedExisting.project.audioAssets ?? []).some(
        (asset) => (decodedExisting.audioBlobs.get(asset.blobId)?.byteLength ?? 0) > 0
      );
    } catch {
      // Indecodable destination: embedded-audio state unknowable — no guard.
    }
    if (existingHasEmbeddedAudio) {
      throw new McpDomainError(
        'AUDIO_DISCARD_REQUIRED',
        `As músicas embutidas em "${filePath}" sairiam do arquivo se um show leve (.fw) fosse gravado aqui.`,
        'Salve em um destino .fwc para preservar o áudio embutido, ou repita com confirmAudioDiscard: true para descartar as músicas deliberadamente.',
        { filePath }
      );
    }
  }

  // FR-016 (no MCP): saving a `.fwc` whose stash has items WITHOUT bytes would
  // produce an incomplete self-contained file — list the pending names.
  if (targetIsFwc) {
    const assets = project.audioAssets ?? [];
    const pendingNames = assets
      .filter((asset) => (audioBlobs?.get(asset.blobId)?.byteLength ?? 0) === 0)
      .map((asset) => asset.name);
    if (pendingNames.length > 0 && !options?.allowIncompleteAudio) {
      throw new McpDomainError(
        'INCOMPLETE_AUDIO',
        `Itens do stash sem conteúdo: ${pendingNames.map((n) => `"${n}"`).join(', ')}. Um arquivo .fwc completo precisa dos bytes de todas as músicas.`,
        'Reimporte os arquivos originais antes de salvar, ou repita com allowIncompleteAudio: true para gravar com os itens marcados como pendentes.',
        { pendingNames }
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
    // FR-013: `.fwc` encodes WITH audio blobs (self-contained); `.fw` is always
    // LIGHT — metadata only, never embeds bytes even when blobs are provided.
    encoded = targetIsFwc ? encodeFwFile(project, audioBlobs) : encodeFwFile(project);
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
