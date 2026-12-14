import * as Linking from "expo-linking";
import type { ApiErrorBody } from "@starter/shared/types";
import { siteConfig } from "@starter/shared/site";
import { API_URL } from "@/lib/api-url";
import { authClient } from "@/lib/auth-client";

// A failed API call, carrying the API's error envelope.
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: ApiErrorBody["error"]["details"],
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type Method = "GET" | "POST" | "PATCH" | "DELETE";

type ApiRequest = {
  method?: Method;
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  signal?: AbortSignal;
  accept?: string;
};

// The origin the API's requireTrustedOrigin checks: the same value the Better
// Auth Expo client sends (`<scheme>://`, or exp://… inside Expo Go).
function appOrigin() {
  return Linking.createURL("", { scheme: siteConfig.scheme });
}

// Calls the Express API as the signed-in user. The session cookie lives in
// SecureStore, so it is sent explicitly; credentials: "omit" keeps the native
// cookie jar from adding a second, stale copy.
async function sendApiRequest(
  path: string,
  {
    method = "GET",
    query,
    body,
    signal,
    accept = "application/json",
  }: ApiRequest = {},
): Promise<Response> {
  const url = new URL(path, API_URL);
  for (const [key, value] of Object.entries(query ?? {}))
    if (value !== undefined) url.searchParams.set(key, String(value));

  const cookie = await authClient.getCookie();
  try {
    return await fetch(url.toString(), {
      method,
      signal,
      credentials: "omit",
      headers: {
        accept,
        "expo-origin": appOrigin(),
        ...(cookie ? { cookie } : {}),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError(
      0,
      "NETWORK_ERROR",
      "We couldn't reach the server. Check your connection and try again.",
    );
  }
}

async function toApiError(response: Response): Promise<ApiError> {
  const payload = (await response.json().catch(() => null)) as
    | Partial<ApiErrorBody>
    | null;
  const error = payload?.error;
  return new ApiError(
    response.status,
    error?.code ?? "HTTP_ERROR",
    error?.message ?? `Request failed with status ${response.status}.`,
    error?.details,
  );
}

export async function apiFetch<T>(
  path: string,
  options: ApiRequest = {},
): Promise<T> {
  const response = await sendApiRequest(path, options);
  if (response.status === 204) return undefined as T;
  if (!response.ok) throw await toApiError(response);
  return (await response.json().catch(() => null)) as T;
}

// Raw body for endpoints that answer with something other than JSON,
// such as `text/csv`.
export async function apiFetchText(
  path: string,
  options: ApiRequest = {},
): Promise<string> {
  const response = await sendApiRequest(path, options);
  if (!response.ok) throw await toApiError(response);
  return response.text();
}

// Readable text for an error, including the first field-level detail.
export function errorMessage(error: unknown) {
  if (error instanceof ApiError) {
    const field = error.details?.[0];
    return field?.field ? `${field.field}: ${field.message}` : error.message;
  }
  return "Something went wrong. Try again.";
}
