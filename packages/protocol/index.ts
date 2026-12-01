import { z } from 'zod';
import type { PlayerView } from '../game-core/index';
const identifier = z.string().min(1).max(80);
const edit = z.discriminatedUnion('type', [
  z.object({ type: z.literal('move'), tile: identifier, target: identifier.nullable(), before: identifier.optional() }),
  z.object({ type: z.literal('release'), tile: identifier }),
  z.object({ type: z.enum(['undo', 'redo', 'reset']) }),
]);
export const commandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready'), ready: z.boolean() }),
  z.object({ type: z.literal('start') }),
  z.object({ type: z.literal('abandon') }),
  z.object({ type: z.literal('edit'), edit }),
  z.object({ type: z.enum(['submit', 'draw']) }),
]);
export const envelopeSchema = z.object({ id: z.string().uuid(), turn: z.number().int().nonnegative(), version: z.number().int().nonnegative(), command: commandSchema });
export const enterSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('create'), name: z.string().trim().min(1).max(24) }),
  z.object({ type: z.literal('join'), name: z.string().trim().min(1).max(24), code: z.string().regex(/^[A-Z2-9]{6}$/) }),
  z.object({ type: z.literal('resume'), token: z.string().length(64), code: z.string().regex(/^[A-Z2-9]{6}$/) }),
]);
export type Envelope = z.infer<typeof envelopeSchema>;
export type Command = z.infer<typeof commandSchema>;
export type Enter = z.infer<typeof enterSchema>;
export type Reply = { ok: true; view: PlayerView; token?: string } | { ok: false; error: string };
