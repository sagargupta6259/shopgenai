import { Global, Module } from '@nestjs/common';
import { InvoicesModule } from '../invoices/invoices.module';
import { IntegrationDiagnosticsService } from './integrations.service';

@Global()
@Module({
  imports: [InvoicesModule],
  providers: [IntegrationDiagnosticsService],
  exports: [IntegrationDiagnosticsService],
})
export class IntegrationsModule {}
