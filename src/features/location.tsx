import { ActivityIndicator } from "react-native";
import { api } from "../data/session";
import { Button, Choices, Copy, Notice, c } from "../ui/kit";
import { useLoad } from "../ui/remote";

const loadCities = () => api.cities();
/** The cities this person can choose, with the only one picked for them. */
export function useCities(chosen: string) {
  const load = useLoad(loadCities);
  const cities = load.value ?? [];
  const city = chosen || (cities.length === 1 ? cities[0].name : "");
  return { ...load, cities, city };
}

export function LocationFields({
  source,
  selected,
  hint = "",
  onCity,
  onArea,
}: {
  source: ReturnType<typeof useCities>;
  selected: string[];
  hint?: string;
  onCity: (city: string) => void;
  onArea: (area: string) => void;
}) {
  const { cities, city, busy, error, refresh } = source;
  // An area that has since left the list still belongs to whoever chose it.
  const areas = [
    ...new Set([
      ...(cities.find((item) => item.name === city)?.areas ?? []),
      ...selected,
    ]),
  ];
  return (
    <>
      {cities.length > 1 && (
        <>
          <Copy kind="label">City</Copy>
          <Choices
            values={cities.map((item) => item.name)}
            current={city}
            onSelect={(name) => {
              if (name !== city) onCity(name);
            }}
          />
        </>
      )}
      {!!city && <Copy kind="label">{"Areas in " + city + hint}</Copy>}
      {!!areas.length && (
        <Choices values={areas} current={selected} onSelect={onArea} />
      )}
      {busy && !cities.length && (
        <ActivityIndicator accessibilityLabel="Loading areas" color={c.ink} />
      )}
      {!!error && !cities.length && (
        <>
          <Notice error body={error} />
          <Button
            title="Load areas again"
            tone="outline"
            onPress={() => void refresh()}
          />
        </>
      )}
    </>
  );
}
