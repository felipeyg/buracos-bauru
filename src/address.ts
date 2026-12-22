export interface Address {
  street: string | null;
  district: string | null;
}

/**
 * Descobre rua e bairro pelo Nominatim, o serviço gratuito do OpenStreetMap.
 * As regras dele pedem no máximo 1 consulta por segundo e só por ação da pessoa,
 * por isso isto roda uma vez por local confirmado, nunca enquanto o mapa se move.
 */
export async function lookupAddress(lng: number, lat: number): Promise<Address> {
  const query = new URLSearchParams({
    format: 'jsonv2', lat: lat.toFixed(6), lon: lng.toFixed(6), zoom: '18', 'accept-language': 'pt-BR',
  });
  const response = await fetch(`https://nominatim.openstreetmap.org/reverse?${query}`, {
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error(`Nominatim: ${response.status}`);
  const { address = {} } = await response.json();
  return {
    street: address.road ?? null,
    district: address.suburb ?? address.neighbourhood ?? address.quarter ?? address.city_district ?? null,
  };
}
