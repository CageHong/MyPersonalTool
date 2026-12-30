import { getHabitHistory } from '@/modules/tasks/server/habits'
import { localDate } from '@/platform/date'
import { handleError, parseId } from '@/app/api/_lib/http'

// 範圍放 query string;缺少時交給 getHabitHistory 回 invalid_format
export async function GET(
  request: Request,
  ctx: RouteContext<'/api/tasks/habits/[habitId]/history'>,
): Promise<Response> {
  const habitId = parseId((await ctx.params).habitId, 'habitId')
  if (habitId instanceof Response) {
    return habitId
  }

  const params = new URL(request.url).searchParams

  try {
    return Response.json(
      getHabitHistory(habitId, params.get('from') as string, params.get('to') as string, localDate(new Date())),
    )
  } catch (error) {
    return handleError('[GET /api/tasks/habits/[habitId]/history]', error, 'Habit not found')
  }
}
