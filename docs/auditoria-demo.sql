-- Consultas de solo lectura. Ejecutar después de las migraciones de diciembre.
-- No copiar resultados con PII a GitHub ni mostrar hashes de credenciales.
BEGIN READ ONLY;

-- A. Pedido de la demostración. Sustituir UUID por el ID real de la orden.
-- SELECT o.id, o.status, c.name AS cliente, r.name AS repartidor,
--        o.delivery_references, o.created_at, o.delivery_accepted_at,
--        o.delivered_at, o.cash_collected_at
-- FROM public.orders o JOIN public.users c ON c.id = o.user_id
-- LEFT JOIN public.users r ON r.id = o.delivery_user_id
-- WHERE o.id = 'UUID_DEL_PEDIDO'::uuid;

-- B. Candidatos a datos de relleno; revisar manualmente. No borrar por regex.
SELECT id, role, is_active FROM public.users
WHERE lower(trim(name)) = 'admin'
   OR lower(name) ~ '\m(test|testing|prueba|pruebas|asdf|qwerty|lorem|ipsum|xxx|null|undefined)\M'
   OR lower(email) ~ '@(pedidos\.local|example\.invalid)$'
   OR regexp_replace(phone, '[^0-9]', '', 'g') ~ '^([0-9])\1*$'
   OR regexp_replace(phone, '[^0-9]', '', 'g') IN ('12345678','87654321');

SELECT id FROM public.products
WHERE lower(name) ~ '\m(test|testing|prueba|pruebas|asdf|qwerty|lorem|ipsum|xxx)\M';

SELECT id, status FROM public.orders
WHERE coalesce(trim(delivery_references), '') = ''
   OR length(trim(delivery_references)) < 5
   OR lower(delivery_address || ' ' || coalesce(delivery_references, ''))
      ~ '\m(test|testing|prueba|pruebas|asdf|qwerty|lorem|ipsum|xxx)\M';

-- C. Reglas de integridad: deberían devolver cero filas.
SELECT id, stock FROM public.products WHERE stock < 0;
SELECT id, status FROM public.orders
WHERE (status IN ('EN_CAMINO','ENTREGADO') AND delivery_user_id IS NULL)
   OR (status = 'ENTREGADO' AND delivered_at IS NULL)
   OR (status = 'ENTREGADO' AND payment_method = 'CASH' AND cash_collected_at IS NULL)
   OR (delivery_user_id IS NOT NULL AND delivery_accepted_at IS NULL)
   OR (delivery_accepted_at < created_at OR delivered_at < delivery_accepted_at)
   OR total <> subtotal + tax_amount;

SELECT delivery_user_id, count(*) AS pedidos_activos FROM public.orders
WHERE delivery_user_id IS NOT NULL AND status IN ('CONFIRMADO','EN_PREPARACION','LISTO','EN_CAMINO')
GROUP BY delivery_user_id HAVING count(*) > 1;

SELECT o.id FROM public.orders o JOIN public.users u ON u.id = o.delivery_user_id
WHERE u.role <> 'DELIVERY';

-- D. Conteos para comparar con restauración local durante ventana sin escrituras.
SELECT 'users' AS tabla, count(*) AS registros FROM public.users
UNION ALL SELECT 'refresh_tokens', count(*) FROM public.refresh_tokens
UNION ALL SELECT 'categories', count(*) FROM public.categories
UNION ALL SELECT 'products', count(*) FROM public.products
UNION ALL SELECT 'orders', count(*) FROM public.orders
UNION ALL SELECT 'order_items', count(*) FROM public.order_items
UNION ALL SELECT '_prisma_migrations', count(*) FROM public._prisma_migrations
ORDER BY tabla;
ROLLBACK;
