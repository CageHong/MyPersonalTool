import { listUnscheduledTaskIds } from '@/modules/tasks/server/schedules'
import { errorResponse } from '@/app/api/_lib/http'

export async function GET(): Promise<Response> {
  try {
    return Response.json(listUnscheduledTaskIds())
  } catch (error) {
    console.error('[GET /api/tasks/schedules/unscheduled]', error)
    return errorResponse(500, 'INTERNAL_ERROR', 'Internal server error')
  }
}
