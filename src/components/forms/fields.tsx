"use client";

import { type ReactNode, useState } from "react";
import { useFormContext } from "react-hook-form";
import { Check, ChevronsUpDown } from "lucide-react";
import { Slot } from "radix-ui";

import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export interface Option {
  value: string;
  label: string;
  hint?: string;
  group?: string;
}

interface BaseProps {
  name: string;
  label: string;
  description?: ReactNode;
  className?: string;
  disabled?: boolean;
  required?: boolean;
}

function Label({ label, required }: { label: string; required?: boolean }) {
  return (
    <FormLabel>
      {label}
      {required ? (
        <span className="text-destructive" aria-hidden="true">
          *
        </span>
      ) : null}
    </FormLabel>
  );
}

export function TextField({
  name,
  label,
  description,
  className,
  disabled,
  required,
  type = "text",
  placeholder,
  inputMode,
  autoComplete,
}: BaseProps & {
  type?: "text" | "email" | "tel" | "url" | "date" | "number" | "password";
  placeholder?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
  autoComplete?: string;
}) {
  const { control } = useFormContext();
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <Label label={label} required={required} />
          <FormControl>
            <Input
              {...field}
              value={field.value ?? ""}
              type={type}
              placeholder={placeholder}
              inputMode={inputMode}
              autoComplete={autoComplete}
              disabled={disabled}
            />
          </FormControl>
          {description ? <FormDescription>{description}</FormDescription> : null}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

/** Amounts and quantities: a decimal keyboard on phones, figures right-aligned. */
export function MoneyField(props: BaseProps & { placeholder?: string }) {
  const { control } = useFormContext();
  return (
    <FormField
      control={control}
      name={props.name}
      render={({ field }) => (
        <FormItem className={props.className}>
          <Label label={props.label} required={props.required} />
          <FormControl>
            <Input
              {...field}
              value={field.value ?? ""}
              inputMode="decimal"
              placeholder={props.placeholder ?? "0.00"}
              disabled={props.disabled}
              className="tabular text-right"
            />
          </FormControl>
          {props.description ? <FormDescription>{props.description}</FormDescription> : null}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

export function DateField(props: BaseProps) {
  return <TextField {...props} type="date" />;
}

export function TextareaField({
  name,
  label,
  description,
  className,
  disabled,
  rows = 3,
  placeholder,
}: BaseProps & { rows?: number; placeholder?: string }) {
  const { control } = useFormContext();
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Textarea {...field} value={field.value ?? ""} rows={rows} placeholder={placeholder} disabled={disabled} />
          </FormControl>
          {description ? <FormDescription>{description}</FormDescription> : null}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

const NONE = "__none";

export function SelectField({
  name,
  label,
  description,
  className,
  disabled,
  required,
  options,
  placeholder = "Choose",
  allowEmpty,
  emptyLabel = "None",
}: BaseProps & {
  options: Option[];
  placeholder?: string;
  /** Adds a "None" choice that stores "". */
  allowEmpty?: boolean;
  emptyLabel?: string;
}) {
  const { control } = useFormContext();
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <Label label={label} required={required} />
          <Select
            value={field.value ? String(field.value) : allowEmpty ? NONE : ""}
            onValueChange={(v) => field.onChange(v === NONE ? "" : v)}
            disabled={disabled}
          >
            <FormControl>
              <SelectTrigger className="w-full" onBlur={field.onBlur}>
                <SelectValue placeholder={placeholder} />
              </SelectTrigger>
            </FormControl>
            <SelectContent>
              {allowEmpty ? <SelectItem value={NONE}>{emptyLabel}</SelectItem> : null}
              {options.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {description ? <FormDescription>{description}</FormDescription> : null}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

/** Searchable select for long lists: parties, items, accounts. */
export function ComboboxField({
  name,
  label,
  description,
  className,
  disabled,
  required,
  options,
  placeholder = "Search",
  emptyText = "No matches.",
  allowEmpty,
  onSelect,
}: BaseProps & {
  options: Option[];
  placeholder?: string;
  emptyText?: string;
  allowEmpty?: boolean;
  onSelect?: (value: string) => void;
}) {
  const { control } = useFormContext();
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <Label label={label} required={required} />
          <Combobox
            value={field.value ?? ""}
            onChange={(v) => {
              field.onChange(v);
              onSelect?.(v);
            }}
            onBlur={field.onBlur}
            options={options}
            placeholder={placeholder}
            emptyText={emptyText}
            allowEmpty={allowEmpty}
            disabled={disabled}
            ariaLabel={label}
            inForm
          />
          {description ? <FormDescription>{description}</FormDescription> : null}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

export function Combobox({
  value,
  onChange,
  onBlur,
  options,
  placeholder = "Search",
  emptyText = "No matches.",
  allowEmpty,
  disabled,
  ariaLabel,
  className,
  inForm,
}: {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  options: Option[];
  placeholder?: string;
  emptyText?: string;
  allowEmpty?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  /** Inside a FormField: wire the label/description/error ids onto the trigger. */
  inForm?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.value === value);
  const groups = [...new Set(options.map((o) => o.group ?? ""))];

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) onBlur?.(); }}>
      <PopoverTrigger asChild>
        <MaybeFormControl inForm={inForm}>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-label={ariaLabel}
            disabled={disabled}
            className={cn("w-full justify-between font-normal", !selected && "text-muted-foreground", className)}
          >
            <span className="truncate">{selected ? selected.label : placeholder}</span>
            <ChevronsUpDown className="size-4 shrink-0 opacity-50" aria-hidden="true" />
          </Button>
        </MaybeFormControl>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] min-w-72 p-0" align="start">
        <Command
          filter={(itemValue, search) => (itemValue.toLowerCase().includes(search.toLowerCase()) ? 1 : 0)}
        >
          <CommandInput placeholder={placeholder} />
          <CommandList>
            <CommandEmpty>{emptyText}</CommandEmpty>
            {allowEmpty ? (
              <CommandGroup>
                <CommandItem value="__none none" onSelect={() => { onChange(""); setOpen(false); }}>
                  None
                </CommandItem>
              </CommandGroup>
            ) : null}
            {groups.map((g) => (
              <CommandGroup key={g || "_"} heading={g || undefined}>
                {options
                  .filter((o) => (o.group ?? "") === g)
                  .map((o) => (
                    <CommandItem
                      key={o.value}
                      value={`${o.label} ${o.hint ?? ""} ${o.value}`}
                      onSelect={() => {
                        onChange(o.value);
                        setOpen(false);
                      }}
                    >
                      <Check className={cn("size-4", o.value === value ? "opacity-100" : "opacity-0")} aria-hidden="true" />
                      <span className="truncate">{o.label}</span>
                      {o.hint ? <span className="text-muted-foreground ml-auto truncate text-xs">{o.hint}</span> : null}
                    </CommandItem>
                  ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function MaybeFormControl({ inForm, children, ...props }: { inForm?: boolean; children: React.ReactElement }) {
  return inForm ? <FormControl {...props}>{children}</FormControl> : <Slot.Root {...props}>{children}</Slot.Root>;
}

export function SwitchField({ name, label, description, className, disabled }: BaseProps) {
  const { control } = useFormContext();
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={cn("flex items-start justify-between gap-4 rounded-lg border p-3", className)}>
          <div className="space-y-0.5">
            <FormLabel>{label}</FormLabel>
            {description ? <FormDescription>{description}</FormDescription> : null}
          </div>
          <FormControl>
            <Switch checked={!!field.value} onCheckedChange={field.onChange} disabled={disabled} />
          </FormControl>
        </FormItem>
      )}
    />
  );
}
