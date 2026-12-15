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
