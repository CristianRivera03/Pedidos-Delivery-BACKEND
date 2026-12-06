export interface OrderMetricsDto {
  ordersToday: number;
  deliveredToday: number;
  cancelledToday: number;
  revenueToday: number;
  avgDeliveryMinutesToday: number | null;
  activeByStatus: { CONFIRMADO: number; EN_PREPARACION: number; LISTO: number; EN_CAMINO: number };
  customersTotal: number;
  generatedAt: string;
}
