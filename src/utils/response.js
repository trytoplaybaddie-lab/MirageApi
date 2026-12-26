function sendSuccess(res, data, statusCode = 200, extra = {}) {
  return res.status(statusCode).json({
    success: true,
    ...extra,
    data
  });
}

function sendError(res, message, statusCode = 500, extra = {}) {
  return res.status(statusCode).json({
    success: false,
    error: message,
    ...extra
  });
}

module.exports = { sendSuccess, sendError };
