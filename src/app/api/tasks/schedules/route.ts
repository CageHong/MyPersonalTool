import {
  createSchedule,
  listSchedulesBetween,
  listTaskSchedules,
  type CreateScheduleInput,
} from '@/modules/tasks/server/schedules'
import { errorResponse, handleError, parseId, readJsonObject } from '@/app/api/_lib/http'

// 兩種查法擇一:?taskId= 或 ?from=&to=
export async function GET(request: Request): Promise<Response> {
  const { searchParams } = new URL(request.url)
  const rawTaskId = searchParams.get('taskId')
  try {
    if (rawTaskId !== null) {
      const taskId = parseId(rawTaskId, 'taskId')
      return taskId instanceof Response ? taskId : Response.json(listTaskSchedules(taskId))
    }
    return Response.json(
      listSchedulesBetween(searchParams.get('from') ?? '', searchParams.get('to') ?? ''),
    )
  } catch (error) {
    return handleError('[GET /api/tasks/schedules]', error, 'Schedule not found')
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
    return Response.json(createSchedule(body as CreateScheduleInput), { status: 201 })
  } catch (error) {
    return handleError('[POST /api/tasks/schedules]', error, 'Schedule not found')
  }
}
