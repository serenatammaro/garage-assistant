/**
 * Workshop Management Software (gestionale) integration interface.
 * The pilot workshop's software is unknown: NO real integration exists. Only official APIs or
 * authorised exports may be used in future — never scraping or direct DB access without consent.
 */
export interface WmsVehicleHistoryItem {
  date: string;
  description: string;
  mileage?: number;
}
export interface WorkOrderStatus {
  plate: string;
  status: "ricevuto" | "in_lavorazione" | "in_attesa_ricambi" | "pronto" | "consegnato";
  updatedAt: string;
}
export interface WorkshopManagementProvider {
  id: string;
  simulated: boolean;
  getVehicleHistory(plate: string): Promise<WmsVehicleHistoryItem[]>;
  getWorkOrderStatus(plate: string): Promise<WorkOrderStatus | null>;
}

/** SIMULATED adapter with fictional data. Not connected to the receptionist's answers. */
export class MockWmsProvider implements WorkshopManagementProvider {
  id = "mock";
  simulated = true;
  private data: Record<string, { history: WmsVehicleHistoryItem[]; status?: WorkOrderStatus["status"] }> = {
    AB123CD: { history: [{ date: "2025-03-14", description: "Tagliando (SIMULATO)", mileage: 85000 }], status: "in_lavorazione" },
    EF456GH: { history: [{ date: "2024-11-02", description: "Sostituzione pastiglie (SIMULATO)", mileage: 52000 }] },
  };
  async getVehicleHistory(plate: string) {
    return this.data[plate]?.history ?? [];
  }
  async getWorkOrderStatus(plate: string) {
    const s = this.data[plate]?.status;
    return s ? { plate, status: s, updatedAt: new Date().toISOString() } : null;
  }
}
