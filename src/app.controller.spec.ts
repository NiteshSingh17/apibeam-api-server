import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { webcrypto } from 'crypto';
import * as request from 'supertest';
import { AppModule } from './app.module';
import { SocketGateway } from './socket/socket.gateway';

describe('options in the URL', () => {
  let app: INestApplication;
  let send: jest.SpyInstance;
  const post = (url: string, body: object = { model: 'gpt-4', messages: [] }) =>
    request(app.getHttpServer()).post(url).send(body);

  beforeAll(async () => {
    (globalThis as any).crypto ??= webcrypto;
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication({ logger: false });
    send = jest
      .spyOn(app.get(SocketGateway), 'sendToRoomAndWait')
      .mockResolvedValue({ ok: true });
    await app.init();
  });
  beforeEach(() => send.mockClear());
  afterAll(() => app.close());

  it.each([
    ['', {}],
    ['?provider=gemini', { provider: 'gemini' }],
    [
      '?provider=Claude&temporary=true',
      { provider: 'claude', temporary: true },
    ],
    ['?temporary=false', { temporary: false }],
    ['?temporary', { temporary: true }],
    ['?model=gemini-2.5-pro', { provider: 'gemini' }],
    ['?model=o3', { provider: 'chatgpt' }],
    ['?model=glm-4.6', { provider: 'zai' }],
    ['?provider=deepseek', { provider: 'deepseek' }],
    ['?model=deepseek-chat', { provider: 'deepseek' }],
    ['?provider=zai&model=anything', { provider: 'zai' }],
  ])('reads "%s"', async (query, options) => {
    await post(`/app/room/chat/completions${query}`).expect(200);
    const [room, message] = send.mock.calls[0];
    expect(room).toBe('room');
    expect(message.route).toBe('chat/completions');
    expect(message.options).toEqual(options);
  });

  it('uses the model from the URL in the payload', async () => {
    await post('/app/room/responses?model=claude-opus-5');
    expect(send.mock.calls[0][1].body.model).toBe('claude-opus-5');
    await post('/app/room/responses');
    expect(send.mock.calls[1][1].body.model).toBe('gpt-4');
  });

  it.each([
    '/app/room?provider=gemini&temporary=true/chat/completions',
    '/app/room/?provider=gemini&temporary=true/chat/completions',
    '/app/room?provider=gemini/chat/completions?temporary=true',
    '/app/room/?provider=gemini&temporary=truechat/completions',
    '/app/room/chat/completions?provider=gemini&temporary=true%2F',
  ])('accepts options in a base URL: %s', async (url) => {
    await post(url).expect(200);
    expect(send.mock.calls[0]).toEqual([
      'room',
      expect.objectContaining({
        route: 'chat/completions',
        options: { provider: 'gemini', temporary: true },
      }),
    ]);
  });

  it.each([
    'provider=gemni',
    'provider=',
    'provider=claude&provider=zai',
    'model=llama-3',
    'temporary=maybe',
  ])('rejects "%s" before sending anything', async (query) => {
    const res = await post(`/app/room/responses?${query}`, { stream: true });
    expect(res.status).toBe(400);
    expect(res.type).toBe('application/json');
    expect(res.body.error.message).toEqual(expect.any(String));
    expect(send).not.toHaveBeenCalled();
  });

  it('works for the test link and GET, and cannot be faked by the payload', async () => {
    await request(app.getHttpServer()).get(
      '/app/room/test-me?message=hi&provider=claude',
    );
    expect(send.mock.calls[0][1]).toMatchObject({
      body: 'hi',
      options: { provider: 'claude' },
    });
    await request(app.getHttpServer()).get('/app/room/models?options=x');
    expect(send.mock.calls[1][1].options).toEqual({});
  });

  it.each(['get', 'post', 'put', 'patch', 'delete'] as const)(
    'sends the %s data inside body',
    async (method) => {
      const call = request(app.getHttpServer())[method](
        '/app/room/v1/responses',
      );
      const data = { prompt: 'hi' };
      await (method === 'get' ? call.query(data) : call.send(data)).expect(200);
      expect(send.mock.calls[0][1]).toEqual({
        body: data,
        route: 'v1/responses',
        options: {},
      });
    },
  );
});
