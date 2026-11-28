import { NotFoundErrorBase, ValidationErrorBase } from '../../../platform/errors'

// 繼承平台的基底:route handler 只認基底(src/app/api/_lib/http.ts)
export class ValidationError extends ValidationErrorBase {
  constructor(fields: Record<string, string>) {
    super('Validation failed', fields)
  }
}

export class NotFoundError extends NotFoundErrorBase {
  constructor(id: number) {
    super(`Task ${id} not found`, id)
  }
}

export class ProjectTodoNotFoundError extends NotFoundErrorBase {
  constructor(projectId: string) {
    super(`Project todo source ${projectId} not found`, projectId)
  }
}

// 設定檔損毀或 I/O 失敗：不繼承平台基底，由 handleError 映成 500 INTERNAL_ERROR
export class ProjectTodosConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProjectTodosConfigError'
  }
}
