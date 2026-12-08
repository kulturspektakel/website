import {Input, NativeSelectField, Text} from '@chakra-ui/react';
import {Field as ChakraField} from '../chakra-snippets/field';
import {
  FieldConfig,
  Field as FormikField,
  GenericFieldHTMLAttributes,
  useField,
} from 'formik';
import * as React from 'react';
import {NativeSelectRoot} from '../chakra-snippets/native-select';

export const ConnectedField = React.forwardRef<
  HTMLDivElement,
  {
    label?: React.ReactNode;
    description?: React.ReactNode;
    helperText?: React.ReactNode;
    errorText?: React.ReactNode;
    optionalText?: React.ReactNode;
    options?: Array<{
      value: string;
      label: string;
    }>;
  } & GenericFieldHTMLAttributes &
    FieldConfig
>(function Field(props, ref) {
  const {
    label,
    children,
    helperText,
    errorText,
    optionalText,
    name,
    required,
    description,
    options,
    ...rest
  } = props;

  const [{value}, {error, touched}] = useField(name);
  const showError = touched && Boolean(error);

  return (
    <ChakraField
      required={required}
      label={label}
      helperText={helperText}
      invalid={showError}
      errorText={showError ? error : errorText}
      optionalText={optionalText}
      ref={ref}
    >
      {description && (
        <Text mt="1" fontSize="sm" color="fg.muted">
          {description}
        </Text>
      )}
      {options ? (
        <NativeSelectRoot>
          {/* An undefined value leaves the select uncontrolled, so the browser
              shows the first enabled option ("Pop") although nothing is
              selected. '' selects the placeholder below. */}
          <FormikField
            name={name}
            as={NativeSelectField}
            {...rest}
            value={value ?? ''}
          >
            {/* Rendered here rather than via NativeSelectField's `placeholder`,
                which makes it a regular option. On a required select it's only
                the starting state, so it can't be picked again (and is left
                out of the list where the browser supports `hidden`); optional
                selects keep it as the way to clear the choice. */}
            <option value="" disabled={required} hidden={required}>
              bitte auswählen…
            </option>
            {options.map(({value, label}) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </FormikField>
        </NativeSelectRoot>
      ) : (
        (children ?? <FormikField name={name} as={Input} {...rest} />)
      )}
    </ChakraField>
  );
});
