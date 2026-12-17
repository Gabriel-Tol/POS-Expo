import { describe, expect, it, jest } from "@jest/globals";
import { render, screen, userEvent } from "@testing-library/react-native";
import { ProductForm } from "@/features/products/components/product-form";

async function renderForm() {
  const onSubmit = jest.fn<
    (input: {
      name: string;
      price: number;
      stock: number | null;
    }) => Promise<void>
  >(async () => {});
  await render(
    <ProductForm
      idPrefix="new"
      submitLabel="Tambah produk"
      pending={false}
      error={null}
      onSubmit={onSubmit}
    />,
  );
  return onSubmit;
}

describe("ProductForm", () => {
  it("submits parsed values: grouped price digits, empty stock as null", async () => {
    const onSubmit = await renderForm();
    const user = userEvent.setup();

    await user.type(screen.getByTestId("new-name"), "  Kopi  ");
    await user.type(screen.getByTestId("new-price"), "12.000");
    await user.press(screen.getByTestId("new-submit"));

    expect(onSubmit).toHaveBeenCalledWith({
      name: "Kopi",
      price: 12000,
      stock: null,
    });
  });

  it("rejects a zero price with a readable message", async () => {
    const onSubmit = await renderForm();
    const user = userEvent.setup();

    await user.type(screen.getByTestId("new-name"), "Kopi");
    await user.type(screen.getByTestId("new-price"), "0");
    await user.press(screen.getByTestId("new-submit"));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText("Harga harus lebih dari 0.")).toBeTruthy();
  });

  it("keeps a positive stock number", async () => {
    const onSubmit = await renderForm();
    const user = userEvent.setup();

    await user.type(screen.getByTestId("new-name"), "Kopi");
    await user.type(screen.getByTestId("new-price"), "12000");
    await user.type(screen.getByTestId("new-stock"), "10");
    await user.press(screen.getByTestId("new-submit"));

    expect(onSubmit).toHaveBeenCalledWith({
      name: "Kopi",
      price: 12000,
      stock: 10,
    });
  });
});
