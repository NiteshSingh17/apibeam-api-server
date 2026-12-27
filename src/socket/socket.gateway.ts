import {
  WebSocketGateway,
  SubscribeMessage,
  MessageBody,
  WebSocketServer,
  ConnectedSocket,
  OnGatewayInit,
} from '@nestjs/websockets';
import { BadGatewayException, GatewayTimeoutException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Server, Socket } from 'socket.io';
import { PROVIDERS, ProviderConfigService } from './provider-config.service';

interface PendingRequest {
  roomId: string;
  resolve: (message: any) => void;
  reject: (error: Error) => void;
  timeout: NodeJS.Timeout;
}

interface ClientFailure {
  roomId: string;
  requestId: string;
  provider: string;
  code: string;
}

interface InactivityData {
  inactivityTimer?: NodeJS.Timeout;
  inactivityListener?: (...args: unknown[]) => void;
}

const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 60 * 1000;
const FAILURE_MESSAGES: Record<string, string> = {
  input_not_found: 'The extension could not find the chat input on the page.',
  send_button_not_found:
    'The extension could not find the send button on the page.',
  response_unreadable: "The extension could not read the site's response.",
  unknown: 'The extension could not complete the request.',
};

@WebSocketGateway({
  cors: { origin: '*' },
})
export class SocketGateway implements OnGatewayInit {
  @WebSocketServer()
  server: Server;

  private pendingRequests = new Map<string, PendingRequest>();

  constructor(private readonly providerConfig: ProviderConfigService) {}

  afterInit() {
    this.providerConfig.onChange((config) =>
      this.server.emit('providerConfig', config),
    );
  }

  /**
   * HTTP Route calls this to emit message and wait for response
   */
  async sendToRoomAndWait(roomId: string, message: any): Promise<any> {
    const requestId = randomUUID();
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        console.log('api timeout');
        reject(
          new GatewayTimeoutException(
            `Request timed out. The ChatGPT tab opened by the extension may have been closed or is no longer available. Please reopen the tab and try again.
              Please watch this video for help you are very close to getting it working:
              https://github.com/niteshSingh17/apibeam/#apibeam`,
          ),
        );
      }, REQUEST_TIMEOUT_MS);

      // Save resolver so WS response can resolve this HTTP request
      this.pendingRequests.set(requestId, { roomId, resolve, reject, timeout });

      // Emit event to room
      this.server.to(roomId).emit('serverMessage', { ...message, requestId });
    });
  }

  private takePending(
    roomId: string,
    requestId?: string,
  ): PendingRequest | undefined {
    const id =
      requestId ??
      [...this.pendingRequests].find(([, p]) => p.roomId === roomId)?.[0];
    const pending = this.pendingRequests.get(id);
    if (!pending || pending.roomId !== roomId) return undefined;
    clearTimeout(pending.timeout);
    this.pendingRequests.delete(id);
    return pending;
  }

  /**
   * Client responds from room → resolve the pending HTTP request
   */
  @SubscribeMessage('clientResponse')
  handleClientResponse(
    @MessageBody() data: { roomId: string; requestId?: string; message: any },
  ) {
    const pending = this.takePending(data.roomId, data.requestId);
    pending?.resolve(data.message); // Fulfill HTTP request
  }

  @SubscribeMessage('clientFailure')
  handleClientFailure(
    @ConnectedSocket() socket: Socket,
    @MessageBody() data: ClientFailure,
  ) {
    if (!data?.requestId || !socket.rooms.has(data.roomId)) return;
    const pending = this.takePending(data.roomId, data.requestId);
    if (!pending) return;

    const provider = PROVIDERS.includes(data.provider)
      ? data.provider
      : 'unknown';
    const code = Object.keys(FAILURE_MESSAGES).includes(data.code)
      ? data.code
      : 'unknown';
    pending.reject(
      new BadGatewayException({
        statusCode: 502,
        error: code,
        provider,
        message: FAILURE_MESSAGES[code],
      }),
    );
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
    const config = this.providerConfig.get();
    if (config) client.emit('providerConfig', config);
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
