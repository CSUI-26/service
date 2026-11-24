import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PERMISSION_CATALOG, type Permission } from '@zenith/shared';
import { PermissionMatrix } from './PermissionMatrix';

describe('PermissionMatrix', () => {
  it('renders all domains and permissions from PERMISSION_CATALOG standalone', () => {
    render(<PermissionMatrix selected={[]} onChange={vi.fn()} />);

    for (const domain of PERMISSION_CATALOG) {
      expect(screen.getByLabelText(domain.label)).toBeInTheDocument();
      for (const perm of domain.permissions) {
        expect(screen.getByText(perm.key)).toBeInTheDocument();
      }
    }
  });

  it('toggles individual permissions and preserves canonical order', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<PermissionMatrix selected={['programs:delete']} onChange={onChange} />);

    const createCheckbox = screen.getByLabelText(/Create Programs/i);
    await user.click(createCheckbox);
    expect(onChange).toHaveBeenCalledWith(['programs:create', 'programs:delete']);
  });

  it('sets indeterminate state on domain toggle when partially selected', () => {
    render(<PermissionMatrix selected={['programs:create']} onChange={vi.fn()} />);

    const domainCheckbox = screen.getByLabelText('Programs') as HTMLInputElement;
    expect(domainCheckbox.checked).toBe(false);
    expect(domainCheckbox.indeterminate).toBe(true);
  });

  it('toggles only allowedPermissions when domain checkbox is clicked', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const allowed: Permission[] = ['programs:create', 'programs:update'];

    const { rerender } = render(
      <PermissionMatrix selected={[]} allowedPermissions={allowed} onChange={onChange} />,
    );

    expect(screen.getByLabelText(/Delete Programs/i)).toBeDisabled();

    await user.click(screen.getByLabelText('Programs'));
    expect(onChange).toHaveBeenLastCalledWith(['programs:create', 'programs:update']);

    rerender(
      <PermissionMatrix
        selected={['programs:create', 'programs:update']}
        allowedPermissions={allowed}
        onChange={onChange}
      />,
    );

    await user.click(screen.getByLabelText('Programs'));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('shows "From role" badge, checks inherited permissions, disables them, and omits them from direct onChange', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <PermissionMatrix
        selected={[]}
        inheritedPermissions={['programs:create']}
        onChange={onChange}
      />,
    );

    const inheritedCheckbox = screen.getByLabelText(/Create Programs/i) as HTMLInputElement;
    expect(inheritedCheckbox.checked).toBe(true);
    expect(inheritedCheckbox).toBeDisabled();
    expect(screen.getByText('From role')).toBeInTheDocument();

    await user.click(screen.getByLabelText('Programs'));
    expect(onChange).toHaveBeenCalledWith(['programs:update', 'programs:delete']);
  });

  it('disables all checkboxes when disabled prop is true', () => {
    render(<PermissionMatrix selected={['programs:create']} disabled onChange={vi.fn()} />);

    const checkboxes = screen.getAllByRole('checkbox');
    for (const checkbox of checkboxes) {
      expect(checkbox).toBeDisabled();
    }
  });
});
