import { Module } from '@nestjs/common';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { UserController } from './user.controller.js';

@Module({
  imports: [OrganizationsModule],
  controllers: [UserController],
})
export class UserModule {}
