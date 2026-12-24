import type { HouseRules } from '../src/types/game';
import type { RoomVisibility } from '../src/types/online';
import { GameRoom, type WorkerEnv } from './GameRoom';
import { LobbyRegistry } from './LobbyRegistry';

export { GameRoom, LobbyRegistry };

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
  }
  return code;
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    // 1. Public Open Tables listing
    if (path === '/api/rooms/public' && request.method === 'GET') {
      const registry = env.LOBBY_REGISTRY.getByName('global');
      const rooms = await registry.listRooms();
      return Response.json({ rooms });
    }

    // 2. Create a new online room
    if (path === '/api/rooms' && request.method === 'POST') {
      let body: {
        hostSessionId?: string;
        hostName?: string;
        visibility?: RoomVisibility;
        rules?: Partial<HouseRules>;
      } = {};
      try {
        body = (await request.json()) as typeof body;
      } catch {
        // Use defaults
      }

      let code = generateRoomCode();
      let stub = env.GAME_ROOMS.getByName(code);
      for (let attempt = 0; attempt < 5; attempt++) {
        const meta = await stub.getRoomMeta();
        if (!meta.exists) break;
        code = generateRoomCode();
        stub = env.GAME_ROOMS.getByName(code);
      }
      const room = await stub.initRoom({
        code,
        hostSessionId: body.hostSessionId || crypto.randomUUID(),
        hostName: body.hostName || 'Host',
        visibility: body.visibility === 'public' ? 'public' : 'private',
        rules: body.rules,
      });

      return Response.json({ code: room.code }, { status: 201 });
    }

    // 3. WebSocket upgrade into a specific GameRoom Durable Object
    const wsMatch = path.match(/^\/api\/rooms\/([A-Z0-9]{4,8})\/ws$/i);
    if (wsMatch) {
      const code = wsMatch[1].toUpperCase();
      const stub = env.GAME_ROOMS.getByName(code);
      return stub.fetch(request);
    }

    // 4. Lightweight room existence check
    const metaMatch = path.match(/^\/api\/rooms\/([A-Z0-9]{4,8})$/i);
    if (metaMatch && request.method === 'GET') {
      const code = metaMatch[1].toUpperCase();
      const stub = env.GAME_ROOMS.getByName(code);
      const meta = await stub.getRoomMeta();
      if (!meta.exists) {
        return Response.json({ error: 'Room not found' }, { status: 404 });
      }
      return Response.json(meta);
    }

    // 5. Fallback to built React SPA static assets
    return env.ASSETS.fetch(request);
  },
};
