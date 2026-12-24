import { DurableObject } from 'cloudflare:workers';
import type { PublicRoomSummary } from '../src/types/online';

const MAX_ROOM_AGE_MS = 2 * 60 * 60 * 1000; // 2 hours

/**
 * Lightweight SQLite Durable Object indexing currently open public rooms ("Open tables").
 * Gameplay itself runs inside isolated per-room GameRoom Durable Objects.
 */
export class LobbyRegistry extends DurableObject<Record<string, unknown>> {
  constructor(ctx: DurableObjectState, env: Record<string, unknown>) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS public_rooms (
          code TEXT PRIMARY KEY,
          data TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        )
      `);
    });
  }

  async upsertRoom(summary: PublicRoomSummary): Promise<void> {
    const now = Date.now();
    this.ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO public_rooms (code, data, updated_at) VALUES (?, ?, ?)`,
      summary.code,
      JSON.stringify(summary),
      now,
    );
  }

  async removeRoom(code: string): Promise<void> {
    this.ctx.storage.sql.exec(`DELETE FROM public_rooms WHERE code = ?`, code);
  }

  async listRooms(): Promise<PublicRoomSummary[]> {
    const cutoff = Date.now() - MAX_ROOM_AGE_MS;
    this.ctx.storage.sql.exec(`DELETE FROM public_rooms WHERE updated_at < ?`, cutoff);

    const rows = this.ctx.storage.sql
      .exec<{ data: string }>(`SELECT data FROM public_rooms ORDER BY updated_at DESC LIMIT 30`)
      .toArray();

    const rooms: PublicRoomSummary[] = [];
    for (const row of rows) {
      try {
        rooms.push(JSON.parse(row.data) as PublicRoomSummary);
      } catch {
        // Ignore malformed entries
      }
    }
    return rooms;
  }
}
