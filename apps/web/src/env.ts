const apiUrl = import.meta.env.VITE_API_URL as string | undefined;
if (!apiUrl) throw new Error('VITE_API_URL is not set (see apps/web/.env.example)');

// ponytail: build-time config; switch to a runtime /config.json if one bundle must serve several environments.
export const API_URL = apiUrl.replace(/\/$/, '');
