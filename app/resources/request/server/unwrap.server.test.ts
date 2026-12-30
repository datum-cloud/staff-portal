import { unwrapServerData } from './unwrap.server';
import type { ComMiloapisIamV1Alpha1User } from '@openapi/iam.miloapis.com/v1alpha1';
import type { ProxyResponse } from '@openapi/shared/core/types.gen';
import { describe, expect, expectTypeOf, it } from 'vitest';

const USER: ComMiloapisIamV1Alpha1User = {
  metadata: { name: 'user-123' },
  spec: { email: 'k@datum.net' },
};

describe('unwrapServerData', () => {
  it('returns response.data unchanged', () => {
    // On the server the SDK hands back the bare resource, typed as an envelope.
    const response = { data: USER as unknown as ProxyResponse<ComMiloapisIamV1Alpha1User> };

    const data = unwrapServerData(response);

    expect(data).toBe(USER);
  });

  it('passes through an undefined body', () => {
    const response: { data: ProxyResponse<ComMiloapisIamV1Alpha1User> | undefined } = {
      data: undefined,
    };

    expect(unwrapServerData(response)).toBeUndefined();
  });

  it('types the result as the unwrapped resource', () => {
    expectTypeOf(
      unwrapServerData<ProxyResponse<ComMiloapisIamV1Alpha1User>>
    ).returns.toEqualTypeOf<ComMiloapisIamV1Alpha1User>();
    expectTypeOf(
      unwrapServerData<ProxyResponse<ComMiloapisIamV1Alpha1User> | undefined>
    ).returns.toEqualTypeOf<ComMiloapisIamV1Alpha1User | undefined>();
    expectTypeOf(unwrapServerData<string>).returns.toEqualTypeOf<string>();
  });
});
