import {
  deleteList,
  updateList,
  type UpdateListPatch,
} from '@/modules/tasks/server/lists'
import { localDate } from '@/platform/date'
import { errorResponse, handleError, parseId, readJsonObject } from '@/app/api/_lib/http'

export async function PATCH(
  request: Request,
  ctx: RouteContext<'/api/tasks/lists/[id]'>,
): Promise<Response> {
  const id = parseId((await ctx.params).id, 'id')
  if (id instanceof Response) {
    return id
  }

  const body = await readJsonObject(request)
  if (!body) {
    return errorResponse(400, 'VALIDATION_FAILED', 'Request body must be a JSON object', {
      body: 'invalid_json',
    })
  }

  try {
    return Response.json(updateList(id, body as UpdateListPatch))
  } catch (error) {
    return handleError('[PATCH /api/tasks/lists/[id]]', error, 'List not found')
  }
}

export async function DELETE(
  _request: Request,
  ctx: RouteContext<'/api/tasks/lists/[id]'>,
): Promise<Response> {
  const id = parseId((await ctx.params).id, 'id')
  if (id instanceof Response) {
    return id
  }

  try {
    deleteList(id, localDate(new Date()))
    return new Response(null, { status: 204 })
  } catch (error) {
    return handleError('[DELETE /api/tasks/lists/[id]]', error, 'List not found')
  }
}
