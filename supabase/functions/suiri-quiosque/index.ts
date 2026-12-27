// O navegador recebe somente a sessão do próprio usuário após a senha correta.
import { handle } from './handler.mjs'
Deno.serve((req: Request) => handle(req, Deno.env, fetch))
