import {
  WebSocketGateway,
  SubscribeMessage,
  MessageBody,
  WebSocketServer,
  ConnectedSocket,
} from '@nestjs/websockets';
import { GatewayTimeoutException } from '@nestjs/common';
import { Server, Socket } from 'socket.io';

interface InactivityData {
  inactivityTimer?: NodeJS.Timeout;
  inactivityListener?: (...args: unknown[]) => void;
}

const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000;

@WebSocketGateway({
  cors: { origin: '*' },
})
export class SocketGateway {
  @WebSocketServer()
  server: Server;

  private pendingResponses = new Map<string, (msg: any) => void>();
  private pendingTimeouts = new Map<string, NodeJS.Timeout>();

  /**
   * HTTP Route calls this to emit message and wait for response
   */
  async sendToRoomAndWait(roomId: string, message: any): Promise<any> {
    return new Promise((resolve, reject) => {
      // Save resolver so WS response can resolve this HTTP request
      this.pendingResponses.set(roomId, resolve);

      const timeout = setTimeout(() => {
        if (this.pendingResponses.has(roomId)) {
          this.pendingResponses.delete(roomId);
          this.pendingTimeouts.delete(roomId);
          console.log('api timeout');
          reject(
            new GatewayTimeoutException(
              `Request timed out. The ChatGPT tab opened by the extension may have been closed or is no longer available. Please reopen the tab and try again.
              Please watch this video for help you are very close to getting it working:
              https://github.com/niteshSingh17/apibeam/#apibeam`,
            ),
          );
        }
      }, 60000);

      // Emit event to room
      this.server.to(roomId).emit('serverMessage', message);
      this.pendingTimeouts.set(roomId, timeout);
    });
  }

  /**
   * Client responds from room → resolve the pending HTTP request
   */
  @SubscribeMessage('clientResponse')
  handleClientResponse(@MessageBody() data: { roomId: string; message: any }) {
    const { roomId, message } = data;
    const resolver = this.pendingResponses.get(roomId);
    const timeout = this.pendingTimeouts.get(roomId);
    if (timeout) {
      clearTimeout(timeout);
      this.pendingTimeouts.delete(roomId);
    }
    if (resolver) {
      resolver(message); // Fulfill HTTP request
      this.pendingResponses.delete(roomId);
    }
  }

  private resetInactivityTimer(socket: Socket) {
    const data = socket.data as InactivityData;
    clearTimeout(data.inactivityTimer);
    data.inactivityTimer = setTimeout(() => {
      delete data.inactivityTimer;
      socket.disconnect(true);
    }, INACTIVITY_TIMEOUT_MS);
  }

  // When API tells user to join room
  joinRoom(client: Socket, roomId: string) {
    client.join(roomId);
    console.log(`Client ${client.id} joined room: ${roomId}`);
    this.server.to(roomId).emit('roomJoined', { roomId });
    this.resetInactivityTimer(client);
  }

  // Socket connected
  handleConnection(@ConnectedSocket() socket: Socket) {
    console.log('Client connected:', socket.id);
    const data = socket.data as InactivityData;
    data.inactivityListener = () => this.resetInactivityTimer(socket);
    socket.onAny(data.inactivityListener);
    this.resetInactivityTimer(socket);
  }

  // Socket disconnected
  handleDisconnect(@ConnectedSocket() socket: Socket) {
    console.log('Client disconnected:', socket.id);
    const data = socket.data as InactivityData;
    clearTimeout(data.inactivityTimer);
    delete data.inactivityTimer;
    if (data.inactivityListener) {
      socket.offAny(data.inactivityListener);
      delete data.inactivityListener;
    }
  }
}
