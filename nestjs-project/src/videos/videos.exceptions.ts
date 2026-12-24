import { DomainException } from '../common/exceptions/domain.exception';

export class ChannelNotFoundException extends DomainException {
  constructor() {
    super('CHANNEL_NOT_FOUND', 404, 'Channel was not found');
  }
}

export class ChannelNotOwnedException extends DomainException {
  constructor() {
    super('CHANNEL_NOT_OWNED', 403, 'Channel is not owned by the caller');
  }
}

export class VideoTooLargeException extends DomainException {
  constructor() {
    super('VIDEO_TOO_LARGE', 413, 'Video exceeds the maximum upload size');
  }
}

export class InvalidVideoContentTypeException extends DomainException {
  constructor() {
    super('VALIDATION_ERROR', 400, 'Content type must be a video media type');
  }
}

export class StorageUnavailableException extends DomainException {
  constructor() {
    super('STORAGE_UNAVAILABLE', 503, 'Object storage is unavailable');
  }
}

export class VideoNotFoundException extends DomainException {
  constructor() {
    super('VIDEO_NOT_FOUND', 404, 'Video was not found');
  }
}

export class VideoNotReadyException extends DomainException {
  constructor() {
    super('VIDEO_NOT_READY', 409, 'Video is not ready for delivery');
  }
}

export class VideoNotOwnedException extends DomainException {
  constructor() {
    super('VIDEO_NOT_OWNED', 403, 'Video is not owned by the caller');
  }
}

export class InvalidUploadStateException extends DomainException {
  constructor() {
    super('INVALID_UPLOAD_STATE', 409, 'Video has no active multipart upload');
  }
}

export class InvalidPartNumbersException extends DomainException {
  constructor() {
    super('VALIDATION_ERROR', 400, 'Part numbers are outside the upload range');
  }
}

export class InvalidMultipartPartsException extends DomainException {
  constructor() {
    super('INVALID_MULTIPART_PARTS', 422, 'Invalid multipart parts or ETags');
  }
}

export class QueueUnavailableException extends DomainException {
  constructor() {
    super('QUEUE_UNAVAILABLE', 503, 'Video processing queue is unavailable');
  }
}

export class UploadCanceledException extends DomainException {
  constructor() {
    super('UPLOAD_CANCELED', 409, 'Upload was canceled and cannot be resumed');
  }
}

export class UploadExpiredException extends DomainException {
  constructor() {
    super('UPLOAD_EXPIRED', 409, 'Draft has expired and cannot be resumed');
  }
}
