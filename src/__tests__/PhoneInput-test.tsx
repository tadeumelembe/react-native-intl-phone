import { useState } from "react";
import { TextInput } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import PhoneInput from "../PhoneInput";
import type { onChangeItem, PhoneInputProps } from "../types";
import { getCountries } from "../utils/countries";

type ValueKey = "e164" | "nationalNumber" | "formattedPhone";

const render = (element: React.ReactElement) => {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(element);
  });
  return renderer;
};

const getInput = (renderer: ReactTestRenderer) => renderer.root.findByType(TextInput);

const changeText = (renderer: ReactTestRenderer, text: string) =>
  act(() => getInput(renderer).props.onChangeText(text));

const setup = (valueKey: ValueKey, props: PhoneInputProps = {}) => {
  const onChange = jest.fn<void, [onChangeItem]>();
  let setValue!: (value: string) => void;
  const Controlled = () => {
    const [value, setState] = useState("");
    setValue = setState;
    return (
      <PhoneInput
        {...props}
        value={value}
        onChange={(item) => {
          onChange(item);
          // Bail out of a feedback loop so a regression fails instead of hanging.
          if (onChange.mock.calls.length < 50) setState(item[valueKey]);
        }}
      />
    );
  };
  const renderer = render(<Controlled />);
  return { renderer, onChange, setValue: (value: string) => act(() => setValue(value)) };
};

describe("controlled value", () => {
  it.each<ValueKey>(["e164", "nationalNumber", "formattedPhone"])(
    "keeps the typed digits when %s is passed back as value",
    (valueKey) => {
      const { renderer, onChange } = setup(valueKey);
      let typed = "";
      for (const digit of "2015550123") {
        typed += digit;
        changeText(renderer, getInput(renderer).props.value + digit);
        expect(getInput(renderer).props.value.replace(/\D/g, "")).toBe(typed);
        expect(onChange).toHaveBeenCalledTimes(typed.length);
      }
      expect(getInput(renderer).props.value).toBe("(201) 555-0123");
      expect(onChange.mock.lastCall?.[0]).toMatchObject({ code: "US", e164: "+12015550123" });
    }
  );

  it("keeps the digits while deleting", () => {
    const { renderer } = setup("e164");
    changeText(renderer, "2015550123");
    changeText(renderer, "(201) 555-012");
    expect(getInput(renderer).props.value).toBe("(201) 555-012");
    changeText(renderer, "2");
    expect(getInput(renderer).props.value).toBe("2");
    changeText(renderer, "");
    expect(getInput(renderer).props.value).toBe("");
  });

  it("does not switch between countries sharing a dial code while typing", () => {
    const onChangeCountry = jest.fn();
    const { renderer, onChange } = setup("e164", { defaultCode: "CA", onChangeCountry });
    changeText(renderer, "2015550123");
    expect(onChange.mock.lastCall?.[0].code).toBe("CA");
    expect(onChangeCountry).not.toHaveBeenCalled();
  });

  it("still applies values set by the parent", () => {
    const { renderer, onChange, setValue } = setup("e164");
    changeText(renderer, "201");
    setValue("+447400123456");
    expect(getInput(renderer).props.value).toBe("7400123456");
    expect(onChange.mock.lastCall?.[0]).toMatchObject({ code: "GB", e164: "+447400123456" });
    setValue("");
    expect(getInput(renderer).props.value).toBe("");
  });

  it("reports the detected country on mount when countryCode is controlled", () => {
    const onChangeCountry = jest.fn();
    render(<PhoneInput countryCode="US" value="+18765551234" onChangeCountry={onChangeCountry} />);
    expect(onChangeCountry).toHaveBeenCalledWith(expect.objectContaining({ code: "JM" }));
  });
});

describe("numbers with +", () => {
  const typeText = (renderer: ReactTestRenderer, text: string) => {
    for (const char of text) changeText(renderer, getInput(renderer).props.value + char);
  };

  it("ignores a typed +", () => {
    const { renderer, onChange } = setup("e164");
    changeText(renderer, "+");
    expect(getInput(renderer).props.value).toBe("");
    expect(onChange).not.toHaveBeenCalled();
    typeText(renderer, "201");
    changeText(renderer, "+(201)");
    changeText(renderer, "(201)+");
    expect(getInput(renderer).props.value).toBe("(201)");
  });

  it("ignores a + typed before digits that look like the dial code", () => {
    const { renderer } = setup("e164", { defaultCode: "EG" });
    typeText(renderer, "201");
    const shown = getInput(renderer).props.value;
    changeText(renderer, `+${shown}`);
    expect(getInput(renderer).props.value).toBe(shown);
  });

  it("strips the selected dial code from a pasted number", () => {
    const { renderer, onChange } = setup("e164");
    changeText(renderer, "+12015550123");
    changeText(renderer, "+12015550123");
    expect(getInput(renderer).props.value).toBe("(201) 555-0123");
    expect(onChange.mock.lastCall?.[0]).toMatchObject({ code: "US", e164: "+12015550123" });
  });

  it("never changes the country, whatever the dial code", () => {
    const others = getCountries().filter((country) => country.dial_code !== "+1");
    for (const { dial_code } of others) {
      const onChangeCountry = jest.fn();
      const { renderer, onChange } = setup("e164", { onChangeCountry });
      changeText(renderer, `${dial_code}123456`);
      expect(getInput(renderer).props.value).toBe("");
      typeText(renderer, `${dial_code}123`);
      expect(onChangeCountry).not.toHaveBeenCalled();
      for (const [item] of onChange.mock.calls) expect(item.code).toBe("US");
      act(() => renderer.unmount());
    }
  });

  it("does not switch between countries sharing the dial code", () => {
    const onChangeCountry = jest.fn();
    const { renderer, onChange } = setup("e164", { onChangeCountry });
    changeText(renderer, "+1 876 555 1234");
    expect(onChange.mock.lastCall?.[0]).toMatchObject({ code: "US", e164: "+18765551234" });
    expect(onChangeCountry).not.toHaveBeenCalled();
  });
});
