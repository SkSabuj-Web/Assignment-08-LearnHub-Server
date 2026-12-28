export function sendSuccess(res, data = null, message = null, status = 200) {
  const body = { success: true };
  if (message) body.message = message;
  if (data !== null) body.data = data;
  return res.status(status).json(body);
}

export function sendError(res, status, message, code = null, details = null) {
  const body = { success: false, message };
  if (code) body.code = code;
  if (details) body.details = details;
  return res.status(status).json(body);
}

export function paginationMeta(page, pageSize, total) {
  return {
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}
