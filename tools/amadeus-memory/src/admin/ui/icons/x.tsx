import { X } from 'lucide-react';
import type { ComponentProps } from 'react';

export function XIcon(props:ComponentProps<typeof X>) {
  return <X aria-hidden="true" {...props}/>;
}
