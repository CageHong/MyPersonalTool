import {
  createFolder,
  type CreateFolderInput,
} from '@/modules/tasks/server/lists'
import { errorResponse, handleError, readJsonObject } from '@/app/api/_lib/http'

export async function POST(request: Request): Promise<Response> {
  const body = await readJsonObject(request)
  if (!body) {
    return errorResponse(400, 'VALIDATION_FAILED', 'Request body must be a JSON object', {
      body: 'invalid_json',
    })
  }

  try {
    return Response.json(createFolder(body as CreateFolderInput), { status: 201 })
  } catch (error) {
    return handleError('[POST /api/tasks/list-folders]', error, 'Folder not found')
  }
}
