import {
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { SocketModule } from './socket/socket.module';
import { ScheduleModule } from '@nestjs/schedule';
import { StreamMiddleware } from './common/middlewares/stream.middleware';
import { BaseUrlQueryMiddleware } from './common/middlewares/base-url-query.middleware';

@Module({
  imports: [SocketModule, ScheduleModule.forRoot()],
  controllers: [AppController],
  providers: [
    AppService,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(BaseUrlQueryMiddleware).forRoutes({
      path: 'app/:roomId',
      method: RequestMethod.ALL,
    });
    consumer.apply(StreamMiddleware).forRoutes(AppController);
  }
}
