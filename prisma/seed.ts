import 'dotenv/config';
import { PrismaClient, Role } from '@prisma/client';
import bcrypt from 'bcrypt';
import { isPlaceholderPhone, isPlaceholderText } from '../src/application/utils/placeholder-text.util';

const prisma = new PrismaClient();

function required(key: string): string {
  const value = process.env[key];
  if (!value || !value.trim()) throw new Error(`Define ${key} en tu .env privado`);
  return key === 'SEED_ADMIN_PASSWORD' ? value : value.trim();
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') throw new Error('Seed prohibido en producción');
  // Do not allow seed on cloud databases even if NODE_ENV is set incorrectly.
  const database = new URL(required('DATABASE_URL'));
  if (!['localhost', '127.0.0.1'].includes(database.hostname)) {
    throw new Error('Seed permitido únicamente en PostgreSQL local');
  }
  const email = required('SEED_ADMIN_EMAIL').toLowerCase();
  const name = required('SEED_ADMIN_NAME');
  const phone = required('SEED_ADMIN_PHONE');
  const password = required('SEED_ADMIN_PASSWORD');
  const rounds = Number(process.env.BCRYPT_SALT_ROUNDS ?? 10);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || /@pedidos\.local$/i.test(email) ||
      isPlaceholderText(name) || name.toLowerCase() === 'admin' ||
      !/^\+?\d{7,15}$/.test(phone) || isPlaceholderPhone(phone) ||
      password.length < 12 || password === 'Admin123!') {
    throw new Error('Configura nombre, correo y teléfono autorizados y una contraseña fuerte (mínimo 12 caracteres)');
  }
  if (!Number.isInteger(rounds) || rounds < 4 || rounds > 15) throw new Error('BCRYPT_SALT_ROUNDS inválido');
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    if (existing.role !== Role.ADMIN || !existing.isActive) throw new Error('La cuenta existente no es un administrador activo');
    console.log('Administrador existente; no se cambiaron sus credenciales.');
    return;
  }
  await prisma.user.create({ data: { email, name, phone, passwordHash: await bcrypt.hash(password, rounds), role: Role.ADMIN, isActive: true } });
  console.log('Administrador local creado correctamente.');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Error de seed');
  process.exitCode = 1;
}).finally(async () => { await prisma.$disconnect(); });
