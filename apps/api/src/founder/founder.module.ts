import { Module } from '@nestjs/common';
import { FounderController } from './founder.controller';
import { FounderService } from './founder.service';
import { FounderSuperManagerService } from './founder-super-manager.service';

@Module({
  controllers: [FounderController],
  providers: [FounderService, FounderSuperManagerService],
  exports: [FounderService, FounderSuperManagerService],
})
export class FounderModule {}
