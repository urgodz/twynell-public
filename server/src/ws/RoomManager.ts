import { Room } from './Room.js';

/** Реестр живых комнат, ключ — ownerId (одна комната на хоста). */
class RoomManager {
  private rooms = new Map<string, Room>();

  open(ownerId: string, allowDirect: boolean): Room {
    let room = this.rooms.get(ownerId);
    if (!room) {
      room = new Room(ownerId, allowDirect);
      this.rooms.set(ownerId, room);
    }
    return room;
  }

  get(ownerId: string): Room | undefined {
    return this.rooms.get(ownerId);
  }

  maybeClose(ownerId: string): void {
    const room = this.rooms.get(ownerId);
    if (room && room.isEmpty()) this.rooms.delete(ownerId);
  }

  close(ownerId: string): void {
    this.rooms.delete(ownerId);
  }
}

export const roomManager = new RoomManager();
