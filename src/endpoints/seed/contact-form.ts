import { RequiredDataFromCollectionSlug } from 'payload'

export const contactFormData: () => RequiredDataFromCollectionSlug<'forms'> = () => {
  return {
    confirmationMessage: {
      root: {
        type: 'root',
        children: [
          {
            type: 'heading',
            children: [
              {
                type: 'text',
                detail: 0,
                format: 0,
                mode: 'normal',
                style: '',
                text: 'The contact form has been submitted successfully.',
                version: 1,
              },
            ],
            direction: 'ltr',
            format: '',
            indent: 0,
            tag: 'h2',
            version: 1,
          },
        ],
        direction: 'ltr',
        format: '',
        indent: 0,
        version: 1,
      },
    },
    confirmationType: 'message',
    createdAt: '2023-01-12T21:47:41.374Z',
    // Nenhum e-mail pronto (decisão 7 da parte 6): o do modelo ia ao endereço que o visitante
    // digita. O dono escolhe no painel o endereço da loja que recebe (fixo, nunca `{{...}}`,
    // src/lib/forms/contactGuard.ts); até lá, os envios ficam em "Envios de formulário".
    emails: [],
    fields: [
      {
        name: 'full-name',
        blockName: 'full-name',
        blockType: 'text',
        label: 'Full Name',
        required: true,
        width: 100,
      },
      {
        name: 'email',
        blockName: 'email',
        blockType: 'email',
        label: 'Email',
        required: true,
        width: 100,
      },
      {
        name: 'phone',
        blockName: 'phone',
        blockType: 'number',
        label: 'Phone',
        required: false,
        width: 100,
      },
      {
        name: 'message',
        blockName: 'message',
        blockType: 'textarea',
        label: 'Message',
        required: true,
        width: 100,
      },
    ],
    redirect: undefined,
    submitButtonLabel: 'Submit',
    title: 'Contact Form',
    updatedAt: '2023-01-12T21:47:41.374Z',
  }
}
