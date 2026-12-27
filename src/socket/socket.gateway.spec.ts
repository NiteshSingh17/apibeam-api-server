import { SocketGateway } from './socket.gateway';

const setup = () => {
  const sent: any[] = [];
  const gateway = new SocketGateway({
    get: () => ({ version: 7 }),
    onChange: jest.fn(),
  } as any);
  gateway.server = {
    to: () => ({ emit: (_event: string, message: any) => sent.push(message) }),
  } as any;
  const socket = { rooms: new Set(['a']) } as any;
  return { gateway, sent, socket };
};

describe('SocketGateway', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => jest.useRealTimers());

  it('matches answers to requests by ID, in any order', async () => {
    const { gateway, sent } = setup();
    const first = gateway.sendToRoomAndWait('a', { route: 'one' });
    const second = gateway.sendToRoomAndWait('a', { route: 'two' });
    const reply = (i: number, message: string) =>
      gateway.handleClientResponse({
        roomId: 'a',
        requestId: sent[i].requestId,
        message,
      });
    reply(1, 'second');
    reply(0, 'first');
    expect(await Promise.all([first, second])).toEqual(['first', 'second']);
  });

  it('answers the oldest request in the room when there is no ID', async () => {
    const { gateway } = setup();
    void gateway.sendToRoomAndWait('b', {}).catch(() => undefined);
    const first = gateway.sendToRoomAndWait('a', {});
    const second = gateway.sendToRoomAndWait('a', {});
    gateway.handleClientResponse({ roomId: 'a', message: 1 });
    gateway.handleClientResponse({ roomId: 'a', message: 2 });
    expect(await Promise.all([first, second])).toEqual([1, 2]);
  });

  it('ignores an answer sent for another room', async () => {
    const { gateway, sent } = setup();
    const request = gateway.sendToRoomAndWait('a', {});
    const { requestId } = sent[0];
    gateway.handleClientResponse({ roomId: 'b', requestId, message: 'bad' });
    gateway.handleClientResponse({ roomId: 'a', requestId, message: 'good' });
    expect(await request).toBe('good');
  });

  it('times out each request separately', async () => {
    const { gateway, sent } = setup();
    const first = gateway.sendToRoomAndWait('a', {});
    const firstResult = expect(first).rejects.toThrow('Request timed out');
    jest.advanceTimersByTime(30000);
    const second = gateway.sendToRoomAndWait('a', {});
    jest.advanceTimersByTime(30000);
    await firstResult;
    const { requestId } = sent[1];
    gateway.handleClientResponse({ roomId: 'a', requestId, message: 'ok' });
    expect(await second).toBe('ok');
  });

  it('fails the request when the extension reports a failure', async () => {
    const { gateway, sent, socket } = setup();
    const request = gateway.sendToRoomAndWait('a', {});
    const result = expect(request).rejects.toMatchObject({
      response: {
        statusCode: 502,
        error: 'input_not_found',
        provider: 'chatgpt',
      },
    });
    gateway.handleClientFailure(socket, {
      roomId: 'a',
      requestId: sent[0].requestId,
      provider: 'chatgpt',
      code: 'input_not_found',
    });
    await result;
  });

  it('ignores failures from clients outside the room', async () => {
    const { gateway, sent, socket } = setup();
    const request = gateway.sendToRoomAndWait('b', {});
    const { requestId } = sent[0];
    gateway.handleClientFailure(socket, {
      roomId: 'b',
      requestId,
      provider: 'chatgpt',
      code: 'input_not_found',
    });
    gateway.handleClientResponse({ roomId: 'b', requestId, message: 'ok' });
    expect(await request).toBe('ok');
  });
});
