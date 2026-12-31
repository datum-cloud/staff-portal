import { AxiosCurlLibrary } from './axios-curl';
import { miloAgentsFor } from './milo-keep-alive.server';
import { upstreamUserAgent } from './user-agent.server';
import { REQUEST_CONTEXT_STORE_KEY } from '@/modules/graphql/context-key';
import { env } from '@/utils/config/env.server';
import {
  AuthenticationError,
  AuthorizationError,
  BadRequestError,
  HttpError,
  isServerFailure,
  NotFoundError,
  SERVER_ERROR_MESSAGE,
  ValidationError,
} from '@/utils/errors';
import { logger } from '@/utils/logger';
import { captureApiError } from '@/utils/logger';
import { AsyncLocalStorage } from 'async_hooks';
import Axios, {
  AxiosError,
  AxiosRequestConfig,
  AxiosResponse,
  InternalAxiosRequestConfig,
} from 'axios';
import { z } from 'zod';

interface RequestContextStore {
  requestId?: string;
  token?: string;
  userId?: string;
  /** The User-Agent to send upstream, already in `upstreamUserAgent` form. */
  userAgent?: string;
}

// Use globalThis so the same AsyncLocalStorage instance is shared across
// modules (axios, GraphQL client, etc.) even after Vite module reloads.
const STORE_KEY = REQUEST_CONTEXT_STORE_KEY;

function getStore(): AsyncLocalStorage<RequestContextStore> {
  if (!(globalThis as any)[STORE_KEY]) {
    (globalThis as any)[STORE_KEY] = new AsyncLocalStorage<RequestContextStore>();
  }
  return (globalThis as any)[STORE_KEY];
}

// Helper to get current request ID
function getCurrentRequestId(): string | undefined {
  return getRequestContext()?.requestId;
}

// Helper to get the full request context (used by GraphQL client)
export function getRequestContext(): RequestContextStore | undefined {
  return getStore().getStore();
}

// The User-Agent for a request to a Datum backend made while serving the
// current request, or the portal's own when there is no request.
export function requestUserAgent(): string {
  return upstreamUserAgent(getRequestContext()?.userAgent);
}

// Helper to run code with request context
export function withRequestContext<T>(ctx: RequestContextStore, fn: () => T): T {
  return getStore().run(ctx, fn);
}

const MAX_RESPONSE_BYTES = 32 * 1024 * 1024;

export const http = Axios.create({
  timeout: 55 * 1000,
  baseURL: env.API_URL,
  // A `url` is always a path on `baseURL`, so it can't send a token elsewhere.
  // The generated API client is unaffected: it passes an empty `baseURL` with
  // the full URL it built from this default or its caller's `baseURL`.
  allowAbsoluteUrls: false,
  maxContentLength: MAX_RESPONSE_BYTES,
});

/** Hides bearer tokens and cookies in a logged curl command. */
function redactCurlCredentials(command: string): string {
  return command
    .replace(/(authorization:\s*)[^'"\n]+/gi, '$1[redacted]')
    .replace(/(cookie:\s*)[^'"\n]+/gi, '$1[redacted]');
}

function defaultLogCallback(curlResult: any, err: any) {
  const { command } = curlResult;
  if (err) {
    logger.error('Axios curl error', { error: err instanceof Error ? err.message : String(err) });
  } else {
    logger.debug('Axios curl command', { command: redactCurlCredentials(command) });
  }
}

const onRequest = (config: InternalAxiosRequestConfig): InternalAxiosRequestConfig => {
  // console.info(`[request] [${JSON.stringify(config)}]`);

  // Automatically add request ID to headers if available in current context
  const requestId = getCurrentRequestId();
  if (requestId) {
    config.headers = config.headers || {};
    config.headers['X-Request-ID'] = requestId;
  }

  // Set here, not as an instance default, so each request carries its own
  // browser's User-Agent. `false` keeps one the caller set itself.
  config.headers.set('User-Agent', requestUserAgent(), false);

  // Milo calls reuse their connection across pauses between clicks; other hosts
  // keep Node's defaults. An agent the caller set itself wins.
  const miloAgents =
    config.httpAgent || config.httpsAgent ? undefined : miloAgentsFor(http.getUri(config));
  if (miloAgents) Object.assign(config, miloAgents);

  // Only log the curl command in development mode
  if (env.isDev) {
    try {
      const curl = new AxiosCurlLibrary(config);
      (config as any).curlObject = curl;
      (config as any).curlCommand = curl.generateCommand();
      (config as any).clearCurl = () => {
        delete (config as any).curlObject;
        delete (config as any).curlCommand;
        delete (config as any).clearCurl;
      };
    } catch (err) {
      // Even if the axios middleware is stopped, no error should occur outside.
      defaultLogCallback(null, err);
    } finally {
      if ((config as any).curlirize !== false) {
        defaultLogCallback(
          {
            command: (config as any).curlCommand,
            object: (config as any).curlObject,
          },
          null
        );
      }
    }
  }

  return config;
};

const onRequestError = (error: AxiosError): Promise<AxiosError> => {
  // console.error(`[request error] [${JSON.stringify(error)}]`);
  return Promise.reject(error);
};

const onResponse = (response: AxiosResponse): AxiosResponse => {
  // console.info(`[response] [${JSON.stringify(response)}]`);
  return response;
};

export const onResponseError = (error: AxiosError): Promise<AxiosError> => {
  // console.error(`[response error] [${JSON.stringify(error)}]`);

  // The caller cancelled it, so there is no failure to log or report.
  if (Axios.isCancel(error)) return Promise.reject(error);

  // Get requestId from AsyncLocalStorage
  const requestId = getCurrentRequestId();

  // Log the API request error with consistent format
  if (requestId) {
    const data = error.response?.data as {
      message?: string;
      reason?: string;
      error?: string;
      error_description?: string;
    };

    logger.error('API Request Error', {
      requestId,
      url: error.config?.url,
      method: error.config?.method,
      status: error.response?.status,
      error: error.message,
      data: Object.fromEntries(
        Object.entries({
          message: data?.message,
          reason: data?.reason,
          error: data?.error,
          error_description: data?.error_description,
        }).filter(([_, v]) => !!v)
      ),
    });
  }

  // Capture server-side API request errors to Sentry
  const sentryError = new Error(`Server API Request Failed: ${error.message}`);
  sentryError.name = 'ServerApiRequestError';

  captureApiError(sentryError, {
    url: error.config?.url,
    method: error.config?.method,
    status: error.response?.status,
    requestId: requestId,
    responseData: error.response?.data,
  });

  // this error mostly comes from API server
  switch (error.response?.status) {
    case 401: {
      const data = error.response?.data as {
        error?: string;
        error_description?: string;
        message?: string;
        reason?: string;
      };
      if (data?.error === 'access_denied' && data?.error_description === 'access token invalid') {
        const authError = new AuthenticationError('Session expired', requestId);
        throw authError.toResponse();
      } else if (data?.message === 'Unauthorized' && data?.reason === 'Unauthorized') {
        const authError = new AuthenticationError(
          'Not authorized to perform this action',
          requestId
        );
        throw authError.toResponse();
      }
      // A 401 that matches neither known shape must not fall through to 403.
      const authError = new AuthenticationError(
        data?.message ?? 'Authentication failed',
        requestId
      );
      throw authError.toResponse();
    }
    case 403: {
      const data = error.response?.data as { message: string; reason: string };
      const authError = new AuthorizationError(
        data?.message ?? 'Not authorized to perform this action',
        requestId
      );
      throw authError.toResponse();
    }
    case 404: {
      const notFoundError = new NotFoundError('Resource not found', requestId);
      throw notFoundError.toResponse();
    }
    case 422: {
      const data = error.response?.data as { message: string; reason: string };
      const validationError = new ValidationError(data.message, requestId);
      throw validationError.toResponse();
    }
    default: {
      const status = error.response?.status;
      const data = error.response?.data as { message: string; reason: string };
      // A 5xx or network failure keeps its upstream text in the log and Sentry
      // above; the browser gets the generic message.
      const message = isServerFailure(status)
        ? SERVER_ERROR_MESSAGE
        : (data?.message ?? 'An unexpected error occurred');
      const httpError = new HttpError(message, status, requestId);
      throw httpError.toResponse();
    }
  }
};

http.interceptors.request.use(onRequest, onRequestError);
http.interceptors.response.use(onResponse, onResponseError);

interface RequestBuilder<TInput = unknown, TOutput = unknown> {
  input<T>(schema: z.ZodType<T>): RequestBuilder<T, TOutput>;
  output<T>(schema: z.ZodType<T>): RequestBuilder<TInput, T>;
  execute(): Promise<TOutput>;
}

export const apiRequest = (config: AxiosRequestConfig): RequestBuilder => {
  let inputSchema: z.ZodType | undefined;
  let outputSchema: z.ZodType | undefined;

  return {
    input(schema) {
      inputSchema = schema;
      return this as any;
    },
    output(schema) {
      outputSchema = schema;
      return this as any;
    },
    async execute() {
      if (inputSchema && config.data) {
        config.data = inputSchema.parse(config.data);
      }

      const response = await http(config);

      // if (outputSchema) {
      //   return outputSchema.parse(response.data);
      // }

      return response.data;
    },
  };
};
