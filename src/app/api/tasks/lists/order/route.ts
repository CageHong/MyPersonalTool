import {
  reorderLists,
  type ReorderListItem,
} from '@/modules/tasks/server/lists'
import { errorResponse, handleError, readJsonObject } from '@/app/api/_lib/http'

export async function PUT(request: Request): Promise<Response> {
  const body = await readJsonObject(request)
  if (!body) {
    return errorResponse(400, 'VALIDATION_FAILED', 'Request body must be a JSON object', {
      body: 'invalid_json',
    })
  }

  try {
    reorderLists(body.folderId as number | null, body.items as ReorderListItem[])
    return new Response(null, { status: 204 })
  } catch (error) {
    return handleError('[PUT /api/tasks/lists/order]', error, 'Folder not found')
  }
}
