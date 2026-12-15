import { ApiError } from './errorHandler.js';

export const requireFields = (fields = []) => (req, res, next) => {
  const missing = fields.filter((field) => {
    const val = req.body?.[field];
    return val === undefined || val === null || (typeof val === 'string' && val.trim() === '');
  });

  if (missing.length > 0) {
    return next(new ApiError(400, `Missing required fields: ${missing.join(', ')}`));
  }
  next();
};
