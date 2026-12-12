import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import { Request } from "express";
import { RequestMeta } from "@src/common/audit";

const USER_AGENT_MAX = 256;

/** IP, User-Agent và requestId của request hiện tại (cho nhật ký kiểm toán). */
export function readRequestMeta(request: Request & { requestId?: string }): RequestMeta {
  const userAgent = request.headers?.["user-agent"];
  return {
    ip: request.ip ?? request.socket?.remoteAddress ?? null,
    userAgent: typeof userAgent === "string" ? userAgent.slice(0, USER_AGENT_MAX) : null,
    requestId: request.requestId ?? null,
  };
}

export const RequestMetadata = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): RequestMeta =>
    readRequestMeta(ctx.switchToHttp().getRequest()),
);
