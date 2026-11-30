import { randomBytes } from 'node:crypto';

export const agentTestToken = randomBytes(32).toString('base64url');
export const testAuthorization = { Authorization: `Bearer ${agentTestToken}` };
