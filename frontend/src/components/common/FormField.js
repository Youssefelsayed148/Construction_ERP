import React from 'react';
import { useLocale } from '../../hooks/useLocale';

export default function FormField({ id, label, error, required = false, hint, as = 'input', children, ...props }) {
  const { t } = useLocale();
  const Component = as;
  const selectChildren = as === 'select' && React.isValidElement(children) && children.type === React.Fragment
    ? React.Children.toArray(children.props.children)
    : children;
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const errorText = error ? (typeof error === 'string' ? t(`common.validation.${error}`, { defaultValue: t('common.validation.invalid') }) : error) : '';
  const fieldProps = { ...props };
  if (as === 'input') {
    // The API returns a date as an ISO instant, which a date field shows as empty.
    if (props.type === 'date' && typeof props.value === 'string') fieldProps.value = props.value.slice(0, 10);
    // Without a step the browser accepts whole numbers only, and refuses 1500.75.
    if (props.type === 'number' && props.step == null) fieldProps.step = 'any';
  }
  const controlProps = {
    id, className: as === 'textarea' ? 'form-textarea' : 'form-input', required, 'aria-required': required,
    'aria-invalid': error ? 'true' : undefined,
    'aria-describedby': [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined,
    ...fieldProps,
  };
  return (
    <div className="form-group">
      <label className="form-label" htmlFor={id}>{label}{required ? ' *' : ''}</label>
      {as === 'select' ? <Component {...controlProps}>{selectChildren}</Component> : <Component {...controlProps} />}
      {hint && <div id={hintId} className="form-hint">{hint}</div>}
      {error && <div className="form-error" id={errorId} role="alert">{errorText}</div>}
    </div>
  );
}
