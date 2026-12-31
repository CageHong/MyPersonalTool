import { createGoal, listGoals, type CreateGoalInput } from '@/modules/tasks/server/goals'
import { errorResponse, handleError, readJsonObject } from '@/app/api/_lib/http'

export async function GET(): Promise<Response> {
  try {
    return Response.json(listGoals())
  } catch (error) {
    console.error('[GET /api/tasks/goals]', error)
    return errorResponse(500, 'INTERNAL_ERROR', 'Internal server error')
  }
}

export async function POST(request: Request): Promise<Response> {
  const body = await readJsonObject(request)
  if (!body) {
    return errorResponse(400, 'VALIDATION_FAILED', 'Request body must be a JSON object', {
      body: 'invalid_json',
    })
  }

  try {
    return Response.json(createGoal(body as CreateGoalInput), { status: 201 })
  } catch (error) {
    return handleError('[POST /api/tasks/goals]', error, 'Goal not found')
  }
}
