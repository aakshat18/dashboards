function notFound(req, res) {
  res.status(404).json({ message: `Route not found: ${req.method} ${req.path}` });
}

function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  console.error(error);
  if (error.code === 11000) return res.status(409).json({ message: "That record already exists." });
  if (error.name === "ValidationError" || error.name === "CastError") return res.status(400).json({ message: error.message });
  res.status(error.status || 500).json({ message: error.status ? error.message : "An unexpected server error occurred." });
}

module.exports = { notFound, errorHandler };
