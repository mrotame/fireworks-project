export class McpDomainError extends Error {
  public readonly code: string;
  public readonly hint?: string;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: string,
    message: string,
    hint?: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'McpDomainError';
    this.code = code;
    this.hint = hint;
    this.details = details;
  }

  public toPayload(): Record<string, unknown> {
    return {
      error: true,
      code: this.code,
      message: this.message,
      ...(this.hint ? { hint: this.hint } : {}),
      ...(this.details ? { details: this.details } : {}),
    };
  }
}

export function formatMcpErrorResult(err: unknown): {
  isError: true;
  content: Array<{ type: 'text'; text: string }>;
} {
  if (err instanceof McpDomainError) {
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: JSON.stringify(err.toPayload(), null, 2),
        },
      ],
    };
  }

  const message =
    err instanceof Error ? err.message : 'Erro interno inesperado no PyroLab MCP.';
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify(
          {
            error: true,
            code: 'INTERNAL_ERROR',
            message,
          },
          null,
          2
        ),
      },
    ],
  };
}

export function formatMcpJsonResult(data: unknown): {
  content: Array<{ type: 'text'; text: string }>;
} {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}
