import { useState } from "react";
import { TextInput } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import PhoneInput from "../PhoneInput";
import type { onChangeItem, PhoneInputProps } from "../types";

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

const typeText = (renderer: ReactTestRenderer, text: string) => {
  for (const char of text) changeText(renderer, getInput(renderer).props.value + char);
};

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

describe("typing an international number", () => {
  it.each([
    ["+447400123456", "GB", "+447400123456"],
    ["00447400123456", "GB", "+447400123456"],
    ["+12015550123", "US", "+12015550123"],
    ["+18765551234", "JM", "+18765551234"],
    ["+258841234567", "MZ", "+258841234567"],
  ])("detects the country of %s", (typed, code, e164) => {
    const { renderer, onChange } = setup("e164", { defaultCode: "PT" });
    typeText(renderer, typed);
    expect(onChange.mock.lastCall?.[0]).toMatchObject({ code, e164, isValid: true });
    expect(getInput(renderer).props.value).not.toMatch(/^(\+|00)/);
  });

  it("shows the raw number, without the dial code label, until the country is known", () => {
    const { renderer, onChange } = setup("e164");
    const labels = () => renderer.root.findAll((node) => node.props.children === "+1").length;
    expect(labels()).toBeGreaterThan(0);
    typeText(renderer, "+447");
    expect(getInput(renderer).props.value).toBe("+447");
    expect(labels()).toBe(0);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("can be deleted back to an empty field", () => {
    const { renderer } = setup("e164");
    typeText(renderer, "+4");
    changeText(renderer, "+");
    expect(getInput(renderer).props.value).toBe("+");
    changeText(renderer, "");
    typeText(renderer, "201");
    expect(getInput(renderer).props.value).toBe("(201)");
  });

  it("clears the reported number when it is replaced by an unfinished one", () => {
    const { renderer, onChange } = setup("e164");
    typeText(renderer, "2015550123");
    changeText(renderer, "+44");
    expect(getInput(renderer).props.value).toBe("+44");
    expect(onChange.mock.lastCall?.[0]).toMatchObject({ e164: "", isValid: false });
  });

  it("stops at the E.164 length limit", () => {
    const { renderer } = setup("e164");
    typeText(renderer, "+99999999999999999999");
    expect(getInput(renderer).props.value).toBe("+999999999999999");
  });

  it("is discarded when a country is selected", () => {
    const element = (countryCode: "US" | "PT") => <PhoneInput countryCode={countryCode} />;
    const renderer = render(element("US"));
    typeText(renderer, "+447");
    act(() => renderer.update(element("PT")));
    expect(getInput(renderer).props.value).toBe("");
  });
});
