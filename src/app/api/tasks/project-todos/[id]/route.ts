import {
  getProjectTodoDetail,
  removeManualProjectTodoSource,
  updateProjectTodo,
} from '@/modules/tasks/server/projectTodos'
import { errorResponse, handleError, readJsonObject } from '@/app/api/_lib/http'
import { PROJECT_TODO_ID_PATTERN, type ProjectTodoPatch } from '@/modules/tasks/lib/projectTodos'

export async function GET(
  _request: Request,
  ctx: RouteContext<'/api/tasks/project-todos/[id]'>,
): Promise<Response> {
  const { id } = await ctx.params
  if (!PROJECT_TODO_ID_PATTERN.test(id)) {
    return errorResponse(400, 'VALIDATION_FAILED', 'Invalid project id', { projectId: 'invalid' })
  }

  try {
    return Response.json(getProjectTodoDetail(id))
  } catch (error) {
    return handleError('[GET /api/tasks/project-todos/[id]]', error, 'Project todo not found')
  }
}

// 修改檔案裡的一個任務。line、raw、revision 指出是哪一行,其餘是要改的欄位
export async function PATCH(
  request: Request,
  ctx: RouteContext<'/api/tasks/project-todos/[id]'>,
): Promise<Response> {
  const { id } = await ctx.params
  if (!PROJECT_TODO_ID_PATTERN.test(id)) {
    return errorResponse(400, 'VALIDATION_FAILED', 'Invalid project id', { projectId: 'invalid' })
  }

  const body = await readJsonObject(request)
  if (body === null) {
    return errorResponse(400, 'VALIDATION_FAILED', 'Body must be a JSON object', { body: 'invalid' })
  }
  const { line, raw, revision, done, title, dueDate, priority } = body
  if (typeof line !== 'number' || typeof raw !== 'string' || typeof revision !== 'string') {
    return errorResponse(400, 'VALIDATION_FAILED', 'Invalid line reference', { ref: 'invalid' })
  }

  try {
    const patch = { done, title, dueDate, priority } as ProjectTodoPatch
    return Response.json(updateProjectTodo(id, { line, raw, revision }, patch))
  } catch (error) {
    return handleError('[PATCH /api/tasks/project-todos/[id]]', error, 'Project todo not found')
  }
}

export async function DELETE(
  _request: Request,
  ctx: RouteContext<'/api/tasks/project-todos/[id]'>,
): Promise<Response> {
  const { id } = await ctx.params
  if (!PROJECT_TODO_ID_PATTERN.test(id)) {
    return errorResponse(400, 'VALIDATION_FAILED', 'Invalid project id', { projectId: 'invalid' })
  }

  try {
    removeManualProjectTodoSource(id)
    return new Response(null, { status: 204 })
  } catch (error) {
    return handleError('[DELETE /api/tasks/project-todos/[id]]', error, 'Project todo not found')
  }
}
