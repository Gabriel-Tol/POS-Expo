// Error text for local (non-API) failures; zod and the stores throw Error.
export function localError(
  error: unknown,
  fallback = "Terjadi kesalahan. Coba lagi.",
) {
  return error instanceof Error && error.message ? error.message : fallback;
}
