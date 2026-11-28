import { getProjectTodoDetail, removeManualProjectTodoSource } from '@/modules/tasks/server/projectTodos'
import { errorResponse, handleError } from '@/app/api/_lib/http'
import { PROJECT_TODO_ID_PATTERN } from '@/modules/tasks/lib/projectTodos'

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
