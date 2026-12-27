import { Module } from '@nestjs/common';
import { ProviderConfigService } from './provider-config.service';
import { SocketController } from './socket.controller';
import { SocketGateway } from './socket.gateway';

@Module({
  imports: [],
  controllers: [SocketController],
  providers: [SocketGateway, ProviderConfigService],
  exports: [SocketGateway],
})
export class SocketModule {}
