# Plan de recuperación ante desastres — Pedidos Delivery

**Responsable:** encargado CI/CD y producción, con aprobación del líder del equipo.
**Alcance:** PostgreSQL de Supabase (esquema `public` de la aplicación), código y migraciones de Prisma, configuración de Render y Netlify. No cubre esquemas administrados de Supabase, archivos de Storage ni secretos fuera de la base. Inventariarlos aparte si se incorporan.

## Objetivos
- RPO: 24 horas. Respaldar al menos diariamente y antes de cambios destructivos; alerta ante fallo de respaldo. Es objetivo, no cumplimiento demostrado.
- RTO: 1 hora. Desde declaración de incidente hasta servicio funcional verificado. El simulacro local mide restauración y validación; no equivale a un failover completo en producción.

## Tres capas
1. Respaldos de Supabase: verificar plan, retención y posibilidad de restaurar en el panel; no asumir que el plan gratuito incluye backups recuperables.
2. Respaldo lógico propio: `pg_dump` formato custom, esquema público, sin ACL ni propietarios. Cifrar, almacenar fuera del proveedor con permisos restringidos y retención acordada (propuesta: 7 diarios y 4 semanales). No publicar dumps ni tokens en Git. Verificar checksum y restauración periódicamente.
3. GitHub: commits de main y migraciones Prisma versionadas reconstruyen estructura y código; no recuperan filas. Guardar también inventario de variables de entorno sin valores y acceso a gestor seguro de secretos.

## Simulacro en Windows (PowerShell + Docker Desktop)

Requisitos: autorización de acceso a Supabase, cliente `pg_dump`/`psql` compatible con la versión del servidor, espacio local protegido, Docker y una ventana sin escrituras si se quieren comparar conteos exactos. Usar la conexión directa o session pooler (no transaction pooler). El password se solicita de forma interactiva; no copiar URI con contraseña a capturas o historial. Usar TLS al conectar a Supabase.

```powershell
# Completar host y usuario obtenidos de Supabase Connect (sin contraseña).
$DbHost = Read-Host 'Host de Supabase (directo o session pooler)'
$DbUser = Read-Host 'Usuario PostgreSQL de Supabase'
$DbPort = 5432
$env:PGSSLMODE = 'require'
$Folder = Join-Path $env:USERPROFILE 'delivery-backup-private'
New-Item -ItemType Directory -Force $Folder | Out-Null
$Dump = Join-Path $Folder ('delivery-' + (Get-Date -Format yyyyMMdd-HHmmss) + '.dump')
$Inicio = Get-Date
pg_dump -h $DbHost -p $DbPort -U $DbUser -W -d postgres -n public -Fc --no-owner --no-acl -f $Dump
if ($LASTEXITCODE -ne 0) { throw 'Falló el respaldo' }
Get-FileHash $Dump -Algorithm SHA256
pg_restore --list $Dump | Select-Object -First 15
```

Comparar conteos usando la consulta D de `docs/auditoria-demo.sql` en Supabase mientras no haya escrituras. Guardar el resultado localmente sin datos personales. Si hay escrituras durante el dump, las diferencias pueden ser legítimas; repetir en ventana controlada. El respaldo contiene datos personales y tokens hasheados; protegerlo y nunca compartirlo.

```powershell
# Base de restauración aislada; utilizar versión mayor compatible con Supabase.
$env:POSTGRES_PASSWORD = [guid]::NewGuid().ToString('N')
docker run --name delivery-drp -e POSTGRES_PASSWORD -e POSTGRES_DB=delivery_restore -d postgres:16
if ($LASTEXITCODE -ne 0) { throw 'No se pudo crear el contenedor' }
Remove-Item Env:POSTGRES_PASSWORD
# Ejecutar hasta obtener "accepting connections".
docker exec delivery-drp pg_isready -U postgres -d delivery_restore
# Solo después de confirmar que la base está lista:
docker cp $Dump delivery-drp:/tmp/delivery.dump
if ($LASTEXITCODE -ne 0) { throw 'Falló la copia' }
docker exec delivery-drp pg_restore -U postgres -d delivery_restore --no-owner --no-acl --exit-on-error /tmp/delivery.dump
if ($LASTEXITCODE -ne 0) { throw 'Falló la restauración' }
docker cp docs/auditoria-demo.sql delivery-drp:/tmp/auditoria.sql
docker exec delivery-drp psql -U postgres -d delivery_restore -v ON_ERROR_STOP=1 -f /tmp/auditoria.sql
if ($LASTEXITCODE -ne 0) { throw 'Falló la auditoría' }
(Get-Date) - $Inicio
```

Si el servidor usa una versión superior a 16 o extensiones fuera de `public`, ajustar la imagen al servidor y preparar las dependencias antes de restaurar. No usar `--clean` ni restaurar en producción en el simulacro. Revisar el reporte de conteos y consultas de integridad; los conteos por sí solos no garantizan equivalencia completa. Si se requiere, ejecutar pruebas funcionales con la base restaurada en un entorno aislado, sin exponer servicios o correos reales.

## Procedimiento ante incidente real
1. Declarar incidente, registrar hora y responsable, detener escrituras/deploys con autorización y determinar causa.
2. Seleccionar último respaldo íntegro previo al incidente, verificar hash y compatibilidad; documentar pérdida estimada (RPO).
3. Restaurar en una instancia nueva o aislada; ejecutar auditoría de conteos, restricciones y registros relevantes; validar migraciones.
4. Reconfigurar secretos de conexión en Render; verificar sondas de salud, login, checkout y WebSocket antes de reabrir el tráfico. Revocar sesiones o rotar credenciales cuando corresponda.
5. Registrar hora de recuperación y comparar RTO; si falla, mantener mantenimiento, informar al líder y escalar. Hacer retrospectiva.

## Evidencia del simulacro (pendiente de ejecutar)

| Campo | Resultado real |
|---|---|
| Fecha / operador | Pendiente |
| Versión de PostgreSQL | Pendiente |
| Hash SHA256 del dump | Pendiente |
| Duración de respaldo y restauración | Pendiente |
| Conteos origen vs destino por tabla | Pendiente |
| Consultas de integridad / smoke tests | Pendiente |
| RPO y RTO observados | Pendiente de validación |

No declarar éxito sin salida real. Tras guardar evidencia y proteger/eliminar el dump local según política, retirar el contenedor de simulacro con `docker rm -f delivery-drp` (solo el contenedor creado para este ejercicio).
