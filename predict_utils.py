from tensorflow.keras.preprocessing import image
import numpy as np
def predict_image(model,image_path,class_indices,target_size=(128,128)):
    img=image.load_img(image_path,target_size=target_size)
    img_array=image.img_to_array(img)/255.0
    img_array=np.expand_dims(img_array,axis=0) #shape: (1,height,width)

    predictions=model.predict(img_array)
    predicted_index=np.argmax(predictions[0])
    confidence=predictions[0][predicted_index]

    # reverse the class_indices dictionary
    class_labels={v:k for k,v in class_indices.items()}
    predicted_class=class_labels[predicted_index]

    print(f"Predicted class: {predicted_class} | confidence: {confidence:.2f}")
    return predicted_class,confidence