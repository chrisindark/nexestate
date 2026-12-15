'use client';

import React, { useId } from 'react';

export interface FieldControlProps {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
}

export interface FieldProps {
  id?: string;
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: string | null;
  required?: boolean;
  className?: string;
  children:
    | React.ReactElement<Record<string, unknown>>
    | ((controlProps: FieldControlProps) => React.ReactNode);
}

export function Field({
  id: providedId,
  label,
  hint,
  error,
  required = false,
  className = '',
  children,
}: FieldProps) {
  const generatedId = useId();
  const id = providedId || generatedId;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;

  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  const controlProps: FieldControlProps = {
    id,
    'aria-describedby': describedBy,
    'aria-invalid': error ? true : undefined,
  };

  let renderedControl: React.ReactNode;
  if (typeof children === 'function') {
    renderedControl = children(controlProps);
  } else if (React.isValidElement(children)) {
    const existingProps = children.props as Record<string, unknown>;
    renderedControl = React.cloneElement(children, {
      id: (existingProps.id as string | undefined) || controlProps.id,
      'aria-describedby':
        (existingProps['aria-describedby'] as string | undefined) ||
        controlProps['aria-describedby'],
      'aria-invalid':
        existingProps['aria-invalid'] !== undefined
          ? existingProps['aria-invalid']
          : controlProps['aria-invalid'],
    });
  } else {
    renderedControl = children;
  }

  return (
    <div className={`min-w-0 space-y-1.5 ${className}`.trim()}>
      <label
        htmlFor={id}
        className="block text-xs font-medium text-zinc-300"
      >
        <span>{label}</span>
        {required && (
          <span className="ml-1 text-rose-400" aria-hidden="true">
            *
          </span>
        )}
      </label>

      {renderedControl}

      {hint && (
        <p id={hintId} className="text-xs text-zinc-400 leading-relaxed">
          {hint}
        </p>
      )}

      {error && (
        <p
          id={errorId}
          role="alert"
          className="text-xs text-rose-400 leading-relaxed"
        >
          {error}
        </p>
      )}
    </div>
  );
}
