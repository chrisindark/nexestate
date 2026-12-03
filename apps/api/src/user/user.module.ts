import { Module } from '@nestjs/common';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { PlatformAccessModule } from '../platform-access/platform-access.module.js';
import { UserController } from './user.controller.js';

@Module({
  imports: [OrganizationsModule, PlatformAccessModule],
  controllers: [UserController],
})
export class UserModule {}
