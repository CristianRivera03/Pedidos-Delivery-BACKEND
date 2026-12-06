-- Renombra el valor: las filas existentes en PAGADO pasan a CONFIRMADO automáticamente.
ALTER TYPE "OrderStatus" RENAME VALUE 'PAGADO' TO 'CONFIRMADO';
-- Nuevo estado. Requiere PostgreSQL 12 o superior (Supabase y CI usan 15/16). No se usa en esta misma migración.
ALTER TYPE "OrderStatus" ADD VALUE 'LISTO' AFTER 'EN_PREPARACION';
