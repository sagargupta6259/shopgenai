import {
  BadRequestException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Global,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Res,
  UseGuards,
} from '@nestjs/common';
import { GlobalRole } from '@prisma/client';
import { Response } from 'express';
import * as fs from 'fs';
import * as path from 'path';
import { CurrentUser, RequestUser } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/guards';
import { generateSecureToken } from '../common/crypto.util';
import { PrismaService } from '../prisma/prisma.service';

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_UPLOAD_EXTENSIONS = new Set([
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.txt',
  '.csv',
]);

@Injectable()
export class StorageService {
  private readonly localUploadDir = path.resolve(process.cwd(), 'uploads');

  constructor(private readonly prisma: PrismaService) {
    if (!fs.existsSync(this.localUploadDir)) {
      fs.mkdirSync(this.localUploadDir, { recursive: true });
    }
  }

  isS3Configured(): boolean {
    return Boolean(
      process.env.STORAGE_ENDPOINT &&
        process.env.STORAGE_ACCESS_KEY &&
        process.env.STORAGE_SECRET_KEY &&
        process.env.STORAGE_BUCKET,
    );
  }

  async saveFile(
    folder: string,
    originalName: string,
    buffer: Buffer,
    options?: { organizationId?: string | null; uploadedById?: string | null; mimeType?: string },
  ): Promise<{ url: string; storageMode: 'local'; key: string }> {
    if (!buffer || buffer.length === 0) {
      throw new BadRequestException('Uploaded file is empty');
    }
    if (buffer.length > MAX_UPLOAD_BYTES) {
      throw new BadRequestException('File exceeds maximum allowed size of 10MB');
    }

    const safeFolder = folder.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeFolder) {
      throw new BadRequestException('Invalid storage folder');
    }

    const rawExt = path.extname(originalName || '').toLowerCase();
    const safeExt = rawExt.replace(/[^a-z0-9.]/g, '') || '.txt';
    if (!ALLOWED_UPLOAD_EXTENSIONS.has(safeExt)) {
      throw new BadRequestException(
        `Unsupported file extension (${safeExt}). Allowed: ${Array.from(ALLOWED_UPLOAD_EXTENSIONS).join(', ')}`,
      );
    }

    const key = `${safeFolder}/${Date.now()}-${generateSecureToken(8)}${safeExt}`;

    const targetDir = path.join(this.localUploadDir, safeFolder);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    const targetPath = path.join(this.localUploadDir, key);
    await fs.promises.writeFile(targetPath, buffer);

    await this.prisma.uploadedFile.create({
      data: {
        organizationId: options?.organizationId ?? null,
        uploadedById: options?.uploadedById ?? null,
        folder: safeFolder,
        storageKey: key,
        originalName: (originalName || `upload${safeExt}`).slice(0, 200),
        mimeType: options?.mimeType || 'application/octet-stream',
        sizeBytes: buffer.length,
      },
    });

    return {
      url: `/api/files/${key}`,
      storageMode: 'local',
      key,
    };
  }

  async assertFileAccess(
    user: RequestUser,
    folder: string,
    filename: string,
  ): Promise<{ filePath: string; originalName: string }> {
    const filePath = this.resolveSafeLocalPath(folder, filename);
    const key = `${folder}/${filename}`;
    const record = await this.prisma.uploadedFile.findUnique({
      where: { storageKey: key },
    });

    if (user.globalRole !== GlobalRole.FOUNDER_SUPER_ADMIN) {
      if (!record || !user.organizationId || record.organizationId !== user.organizationId) {
        throw new ForbiddenException('Access denied to file outside your organization');
      }
    }

    return { filePath, originalName: record?.originalName || filename };
  }

  resolveSafeLocalPath(folder: string, filename: string): string {
    if (
      !/^[a-zA-Z0-9_-]+$/.test(folder) ||
      !/^[a-zA-Z0-9._-]+$/.test(filename) ||
      filename.includes('..')
    ) {
      throw new BadRequestException('Invalid file path');
    }
    const fullPath = path.resolve(this.localUploadDir, folder, filename);
    if (!fullPath.startsWith(this.localUploadDir + path.sep)) {
      throw new ForbiddenException('Access denied');
    }
    if (!fs.existsSync(fullPath)) {
      throw new NotFoundException('File not found');
    }
    return fullPath;
  }

  async deleteFile(
    user: RequestUser,
    folder: string,
    filename: string,
  ): Promise<{ deleted: true; key: string }> {
    const filePath = this.resolveSafeLocalPath(folder, filename);
    const key = `${folder}/${filename}`;
    const record = await this.prisma.uploadedFile.findUnique({
      where: { storageKey: key },
    });

    if (user.globalRole !== GlobalRole.FOUNDER_SUPER_ADMIN) {
      if (!record || !user.organizationId || record.organizationId !== user.organizationId) {
        throw new ForbiddenException('Access denied to delete file outside your organization');
      }
    }

    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    if (record) {
      await this.prisma.uploadedFile.delete({ where: { id: record.id } });
    }
    return { deleted: true, key };
  }
}

@Controller('files')
@UseGuards(JwtAuthGuard)
export class FilesController {
  constructor(private readonly storageService: StorageService) {}

  @Get(':folder/:filename')
  async getFile(
    @CurrentUser() user: RequestUser,
    @Param('folder') folder: string,
    @Param('filename') filename: string,
    @Res() res: Response,
  ) {
    if (!user) throw new ForbiddenException();
    const { filePath, originalName } = await this.storageService.assertFileAccess(
      user,
      folder,
      filename,
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${originalName.replace(/"/g, '')}"`);
    return res.sendFile(filePath);
  }

  @Delete(':folder/:filename')
  async removeFile(
    @CurrentUser() user: RequestUser,
    @Param('folder') folder: string,
    @Param('filename') filename: string,
  ) {
    if (!user) throw new ForbiddenException();
    return this.storageService.deleteFile(user, folder, filename);
  }
}

@Global()
@Module({
  controllers: [FilesController],
  providers: [StorageService],
  exports: [StorageService],
})
export class StorageModule {}
