from gatherx.core.errors import ApiError


class MediaNotFound(ApiError):
    status = 404
    code = "MEDIA_NOT_FOUND"
    message = "Image not found"


class MediaTooLarge(ApiError):
    status = 413
    code = "MEDIA_TOO_LARGE"
    message = "Image exceeds the upload size or dimension limit"


class UnsupportedImage(ApiError):
    status = 415
    code = "MEDIA_UNSUPPORTED_IMAGE"
    message = "Upload a valid JPEG, PNG or WebP image"


class InvalidUpload(ApiError):
    status = 422
    code = "MEDIA_INVALID_UPLOAD"
    message = "Upload one image in the file field"


class MediaRateLimited(ApiError):
    status = 429
    code = "RATE_LIMITED"
    message = "Too many image uploads. Try again later."


class MediaUnavailable(ApiError):
    status = 503
    code = "MEDIA_UNAVAILABLE"
    message = "Image storage is temporarily unavailable"
