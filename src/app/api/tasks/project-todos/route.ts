import { listProjectTodoSources } from '@/modules/tasks/server/projectTodos'
import { handleError } from '@/app/api/_lib/http'

export async function GET(): Promise<Response> {
  try {
    return Response.json(listProjectTodoSources())
  } catch (error) {
    return handleError('[GET /api/tasks/project-todos]', error, 'Project todo not found')
  }
}
