import {
  createTag,
  listTags,
  type TagInput,
} from '@/modules/tasks/server/tags'
import { errorResponse, handleError, readJsonObject } from '@/app/api/_lib/http'

export async function GET(): Promise<Response> {
  try {
    return Response.json(listTags())
  } catch (error) {
    console.error('[GET /api/tasks/tags]', error)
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
    return Response.json(createTag(body as TagInput), { status: 201 })
  } catch (error) {
    return handleError('[POST /api/tasks/tags]', error, 'Tag not found')
  }
}
